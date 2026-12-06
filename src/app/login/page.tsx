export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next = "/", error } = await searchParams;
  return (
    <form method="post" action="/api/login" className="login">
      <h1>Sign in</h1>
      <p className="muted">This feed is private. Enter the password once on this device.</p>
      <input type="hidden" name="next" value={next} />
      <input type="password" name="password" placeholder="Password" autoFocus autoComplete="current-password" />
      {error ? <p className="error">Wrong password.</p> : null}
      <button className="btn primary" type="submit">Sign in</button>
    </form>
  );
}
