// Launch screen: shown while the app checks who is signed in.
export function Splash() {
  return (
    <div className="splash" role="status" aria-label="Loading">
      <img src="/logo.png" alt="" className="splash-logo" />
      <div className="splash-track" aria-hidden="true"><i /></div>
    </div>
  );
}
