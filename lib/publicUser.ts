// A user row as it may leave the server: without the password hash and the one-time
// benefit activation token.
export function withoutSecrets<T extends Record<string, unknown>>(
  user: T,
): Omit<T, 'password' | 'benefitActivationToken'> {
  const { password: _password, benefitActivationToken: _token, ...rest } = user
  return rest
}
