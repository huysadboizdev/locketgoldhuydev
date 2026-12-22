import type {ProApp} from './benefits';
import meituLogo from '../../assets/apps/meitu-logo.png';
const names:Record<ProApp,string>={spotify:'Spotify',youtube:'YouTube',soundcloud:'SoundCloud',wink:'Wink',meitu:'Meitu'};
export function AppIcon({app}:{app:ProApp}) {
  if(app==='meitu')return <span className="pro-app-icon pro-app-icon--meitu"><img src={meituLogo} alt="Meitu" width="30" height="30" loading="lazy" decoding="async"/></span>;
  return <span className={`pro-app-icon pro-app-icon--${app}`}>
    <svg role="img" aria-label={names[app]} viewBox="0 0 32 32" width="30" height="30" focusable="false">
      {app==='spotify'?<><circle cx="16" cy="16" r="14" fill="#1ed760"/><circle cx="16" cy="16" r="10" fill="#101512"/><g fill="none" stroke="#1ed760" strokeLinecap="round"><path d="M9.4 12.6c4.7-1.5 9.2-1.1 13 1" strokeWidth="2.3"/><path d="M10.4 16.6c3.8-1.2 7.3-.8 10.6.8" strokeWidth="2"/><path d="M11.5 20.2c2.9-.8 5.8-.5 8.3.8" strokeWidth="1.7"/></g></>:
      app==='youtube'?<><rect x="2" y="6" width="28" height="20" rx="6" fill="#ff0033"/><path d="m13 11 9 5-9 5z" fill="white"/></>:
      app==='soundcloud'?<><rect x="1" y="1" width="30" height="30" rx="7" fill="#ff5500"/><path d="M14 23h10a5 5 0 0 0 .3-10 7 7 0 0 0-13-1v11z" fill="white"/><g stroke="white" strokeLinecap="round"><path d="M9 13v10M6.5 15v8M4 18v4" strokeWidth="1.7"/></g></>:
      <><rect x="1" y="1" width="30" height="30" rx="7" fill="#0c0c0c"/><path d="M24 11a10 10 0 1 0 .3 10.3" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"/><path d="M11 18q5 5 10 0" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round"/><path d="m12 11 3 1M20 9l2-1" stroke="white" strokeWidth="2.3" strokeLinecap="round"/><circle cx="25" cy="6" r="2" fill="white"/></>}
    </svg>
  </span>;
}
