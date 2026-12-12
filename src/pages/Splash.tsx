import { useEffect, useState } from 'react';
// Launch screen: the logo with a bar that fills up while the app checks who is signed in.
// The first Splash of a visit plays the fill; any later one (another screen still loading) shows the bar already full.
let played = false;
export const SPLASH_MS = 900;
export function Splash() {
  const [replay] = useState(() => !played);
  useEffect(() => { played = true; }, []);
  return (
    <div className="splash" role="status" aria-label="Loading">
      <img src="/logo.png" alt="" className="splash-logo" />
      <div className="splash-track" aria-hidden="true"><i className={replay ? 'fill' : 'full'} style={{ animationDuration: SPLASH_MS + 'ms' }} /></div>
    </div>
  );
}
