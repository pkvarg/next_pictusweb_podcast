// auth.ts
import NextAuth from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import { isValidPassword } from './isValidPassword'
import prisma from '@/db/db'
import { rateLimit } from './rateLimit'
import { verifyImpersonationToken } from './impersonationToken'
import { Product } from '@prisma/client'
import {
  deviceTokenFromCookieHeader,
  isTrustedDevice,
  issueLoginCode,
  passwordFingerprint,
  secondFactorSkipped,
  verifyLoginCode,
} from './loginOtp'

// Thrown from authorize() to tell the login page what it has to do next. NextAuth hands the
// message to the client as the sign-in error; no session exists at that point.
class SecondFactorError extends Error {}

const SESSION_USER_SELECT = {
  id: true,
  role: true,
  active: true,
  deletedAt: true,
  password: true,
  organizationId: true,
  isFleetManager: true,
} as const

// Runs every time the session is read. A deleted or deactivated user, or one whose password
// has changed since this token was issued, loses the session; role, organization and the
// fleet manager flag follow the database instead of staying frozen for the token's 30 days.
async function refreshToken(token: any): Promise<void> {
  const dbUser = token.id
    ? await prisma.user.findUnique({ where: { id: token.id }, select: SESSION_USER_SELECT })
    : token.email
      ? await prisma.user.findUnique({ where: { email: token.email }, select: SESSION_USER_SELECT })
      : null

  // An admin may impersonate a deactivated user, so only that case tolerates active=false.
  if (!dbUser || dbUser.deletedAt || (!dbUser.active && !token.impersonatedBy)) {
    token.invalid = true
    return
  }

  const fingerprint = passwordFingerprint(dbUser.password)
  if (token.pwv === undefined) {
    token.pwv = fingerprint
  } else if (token.pwv !== fingerprint) {
    token.invalid = true
    return
  }

  token.id = dbUser.id
  token.role = dbUser.role
  token.organizationId = dbUser.organizationId
  token.organization = dbUser.organizationId
  token.isFleetManager = dbUser.isFleetManager

  if (dbUser.organizationId) {
    const org = await prisma.organization.findUnique({
      where: { id: dbUser.organizationId },
      select: { deletedAt: true, product: true },
    })
    token.organizationDeleted = org?.deletedAt ? true : false
    token.product = org?.product ?? Product.FLEETSYNC
  } else {
    token.organizationDeleted = false
    token.product = Product.FLEETSYNC
  }
}

// Extend the built-in session types
declare module 'next-auth' {
  interface Session {
    user: {
      id: string
      email: string
      name: string
      role?: string
      organization?: string // Contains organizationId (UUID) after migration
      organizationId?: string // Explicit organizationId field
      isFleetManager?: boolean
      organizationDeleted?: boolean
      product?: Product // Which product the user's organization uses (FleetSync by default)
      impersonatedBy?: string // Admin user id when this is an impersonated session
    }
  }

  interface User {
    id: string
    email: string
    name: string
    role?: string
    organization?: string // Contains organizationId (UUID) after migration
    organizationId?: string // Explicit organizationId field
    isFleetManager?: boolean
    product?: Product
    impersonatedBy?: string
  }
}

// Export auth options for use in other files
export const authOptions = {
  // Force Secure session cookies in production (origin sits behind the Cloudflare
  // proxy, so NextAuth may not auto-detect HTTPS). Keep off in dev (http://localhost).
  useSecureCookies: process.env.NODE_ENV === 'production',
  session: {
    strategy: 'jwt' as const,
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  pages: {
    signIn: '/auth/login',
    error: '/auth/error',
  },
  callbacks: {
    async signIn({ user, account }: any) {
      console.log('JWT SignIn attempt:', user.email, 'Provider:', account?.provider)

      // Impersonation is already authorized inside the 'impersonate' provider (signed token minted
      // only after an admin check), so don't re-run the active/not-deleted gate here.
      if (account?.provider === 'impersonate') {
        return true
      }

      // Check if user exists in database for JWT mode
      if (account?.provider !== 'credentials') {
        const dbUser = await prisma.user.findUnique({
          where: {
            email: user.email,
            deletedAt: null,
            active: true,
          },
        })

        if (!dbUser) {
          console.log('ACCESS DENIED - User not found:', user.email)
          return false
        }

        console.log('ACCESS GRANTED - User found:', user.email)
        return true
      }

      return true
    },
    async jwt({ token, user, account }: any) {
      try {
        if (user && account) {
          const isImpersonation = account.provider === 'impersonate'

          // Get user data from database for JWT
          const dbUser = await prisma.user.findUnique({
            where: { email: user.email },
          })

          if (dbUser) {
            token.id = dbUser.id
            token.role = dbUser.role
            token.email = dbUser.email
            token.name = `${dbUser.firstName} ${dbUser.lastName}`
            token.organizationId = dbUser.organizationId
            token.organization = dbUser.organizationId // Use organizationId (UUID) first
            token.isFleetManager = dbUser.isFleetManager
            token.impersonatedBy = isImpersonation ? user.impersonatedBy : undefined
            token.pwv = passwordFingerprint(dbUser.password)
            token.otpAt = user.secondFactor === 'code' ? Date.now() : undefined

            // Check if organization is soft-deleted + load its product dimension
            if (dbUser.organizationId) {
              const org = await prisma.organization.findUnique({
                where: { id: dbUser.organizationId },
                select: { deletedAt: true, product: true },
              })
              token.organizationDeleted = org?.deletedAt ? true : false
              token.product = org?.product ?? Product.FLEETSYNC
            } else {
              token.organizationDeleted = false
              token.product = Product.FLEETSYNC
            }

            // Update login tracking — never for impersonation, so it stays out of the per-user counts.
            if (!isImpersonation) {
              await prisma.user.update({
                where: { id: dbUser.id },
                data: {
                  lastLoggedIn: new Date(),
                  loginCount: { increment: 1 },
                },
              })
            }
          } else {
          }
        } else if (!token.invalid) {
          await refreshToken(token)
        }

        return token
      } catch (error) {
        console.error('JWT callback error:', error)
        return token
      }
    },
    async session({ session, token }: any) {
      try {
        // An empty session makes getServerSession() return null and the client sign out.
        if (token?.invalid) return {}

        if (token) {
          session.user.id = token.id
          session.user.role = token.role?.toLowerCase() || 'client'
          session.user.email = token.email
          session.user.name =
            token.name || `${token.firstName || ''} ${token.lastName || ''}`.trim()
          session.user.organizationId = token.organizationId
          session.user.organization = token.organization
          session.user.isFleetManager = token.isFleetManager || false
          session.user.organizationDeleted = token.organizationDeleted || false
          session.user.product = token.product || Product.FLEETSYNC
          session.user.impersonatedBy = token.impersonatedBy || undefined
        }

        return session
      } catch (error) {
        console.error('Session callback error:', error)
        return session
      }
    },
  },
  providers: [
    CredentialsProvider({
      name: 'Credentials Login',
      credentials: {
        username: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
        code: { label: 'Code', type: 'text' },
        verificationToken: { label: 'Verification token', type: 'text' },
        locale: { label: 'Locale', type: 'text' },
      },
      async authorize(credentials, req) {
        console.log('Credentials login attempt for:', credentials?.username)

        if (!credentials?.username || !credentials?.password) {
          console.log('Missing credentials')
          return null
        }

        // Rate limit: 5 failed attempts per email per 15 min
        const emailKey = `login_fail:${credentials.username.toLowerCase()}`
        const emailLimit = rateLimit({
          key: emailKey,
          maxAttempts: 5,
          windowMs: 15 * 60 * 1000,
          checkOnly: true,
        })
        if (!emailLimit.success) {
          console.log('Rate limit exceeded for email:', credentials.username)
          return null
        }

        try {
          // Find user in database
          const user = await prisma.user.findUnique({
            where: {
              email: credentials.username,
              deletedAt: null,
              active: true,
            },
          })

          if (!user) {
            console.log(
              'Credentials login FAILED for:',
              credentials.username,
              '- User not found or inactive',
            )
            return null
          }

          // Check if user has a password (credentials login)
          if (!user.password) {
            console.log(
              'Credentials login FAILED for:',
              credentials.username,
              '- No password set (OAuth user)',
            )
            return null
          }

          // Check if user is allowed to use credentials login
          if (user.loginProvider && user.loginProvider !== 'credentials') {
            console.log(
              'Credentials login FAILED for:',
              credentials.username,
              '- User must use:',
              user.loginProvider,
            )
            return null
          }

          // Check password
          let isValidPwd = false
          if (user.password) {
            isValidPwd = await isValidPassword(credentials.password, user.password)
          }

          if (!isValidPwd) {
            // Record the failed attempt for rate limiting
            rateLimit({ key: emailKey, maxAttempts: 5, windowMs: 15 * 60 * 1000 })
            console.log('Credentials login FAILED for:', credentials.username, '- Invalid password')
            return null
          }

          // Second factor: the password alone never opens a session. A device the user
          // trusted earlier passes; otherwise the emailed code has to come with the password.
          const headers = (req?.headers ?? {}) as Record<string, string | undefined>
          let secondFactor: 'skipped' | 'device' | 'code'
          if (secondFactorSkipped()) {
            secondFactor = 'skipped'
          } else if (await isTrustedDevice(user.id, deviceTokenFromCookieHeader(headers.cookie))) {
            secondFactor = 'device'
          } else if (credentials.code && credentials.verificationToken) {
            const verdict = await verifyLoginCode(
              user.id,
              credentials.verificationToken,
              credentials.code,
            )
            if (verdict !== 'OK') {
              throw new SecondFactorError(verdict === 'TOO_MANY' ? '2FA_TOO_MANY' : '2FA_INVALID')
            }
            secondFactor = 'code'
          } else {
            const issued = await issueLoginCode(user, {
              locale: credentials.locale,
              userAgent: headers['user-agent'],
              ipAddress: headers['cf-connecting-ip'],
            })
            throw new SecondFactorError(
              issued.ok ? `2FA_REQUIRED:${issued.verificationToken}` : `2FA_${issued.reason}`,
            )
          }

          // Update last login info
          await prisma.user.update({
            where: { id: user.id },
            data: {
              lastLoggedIn: new Date(),
              loginCount: { increment: 1 },
            },
          })

          console.log('Credentials login SUCCESS for:', credentials.username)
          // Return user object compatible with database adapter
          return {
            id: user.id,
            name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
            email: user.email,
            image: user.image,
            secondFactor,
          }
        } catch (error) {
          if (error instanceof SecondFactorError) throw error
          console.error('Credentials login ERROR for:', credentials.username, error)
          return null
        }
      },
    }),
    CredentialsProvider({
      id: 'impersonate',
      name: 'Impersonate',
      credentials: {
        token: { label: 'Token', type: 'text' },
      },
      async authorize(credentials) {
        const raw = credentials?.token
        if (!raw) return null

        const claims = verifyImpersonationToken(raw)
        if (!claims) {
          console.log('Impersonation FAILED - invalid or expired token')
          return null
        }

        const target = await prisma.user.findUnique({
          where: { id: claims.sub },
        })
        if (!target || target.deletedAt) {
          console.log('Impersonation FAILED - target not found:', claims.sub)
          return null
        }

        console.log(
          'Impersonation SUCCESS - by:',
          claims.by ?? '(return-to-admin)',
          'as:',
          target.email,
        )
        return {
          id: target.id,
          name: `${target.firstName || ''} ${target.lastName || ''}`.trim() || target.email,
          email: target.email,
          image: target.image,
          impersonatedBy: claims.by,
        }
      },
    }),
  ],
}

// Initialize NextAuth with the auth options
export default NextAuth(authOptions)
