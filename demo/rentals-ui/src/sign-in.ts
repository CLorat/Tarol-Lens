/** Who uses the app: a user name and their roles. */
export interface Who {
  readonly user: string;
  readonly roles: readonly string[];
}

/** Reads `user:role,role` (the `as` query parameter); a rider named ada without it. */
export function signedIn(as: string | null): Who {
  const [user, roles] = (as ?? 'ada:rider').split(':');
  return { user: user === undefined || user === '' ? 'ada' : user, roles: (roles ?? '').split(',').filter(Boolean) };
}
