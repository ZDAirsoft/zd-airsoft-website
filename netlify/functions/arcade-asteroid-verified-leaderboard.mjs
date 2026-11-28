import {handleAARead} from './arcade-asteroid-service.mjs';
export const config={path:'/arcade/api/asteroid-verified-leaderboard',rateLimit:{windowLimit:60,windowSize:60,aggregateBy:['ip','domain']}};
export default function handler(req){return handleAARead(req,'ranking');}
