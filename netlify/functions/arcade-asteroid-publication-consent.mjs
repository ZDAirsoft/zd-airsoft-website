import {handleAAConsent} from './arcade-asteroid-service.mjs';
export const config={path:'/arcade/api/asteroid-publication-consent'};
export default function handler(req){return handleAAConsent(req);}
