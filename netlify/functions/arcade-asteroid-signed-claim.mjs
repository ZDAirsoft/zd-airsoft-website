import {handleAAClaim} from './arcade-asteroid-service.mjs';
export const config={path:'/arcade/api/asteroid-signed-claim',rateLimit:{windowLimit:60,windowSize:60,aggregateBy:['ip','domain']}};
export default function handler(req){return handleAAClaim(req);}
