import {handleAARead} from './arcade-asteroid-service.mjs';
export const config={path:'/arcade/api/asteroid-verified-history'};
export default function handler(req){return handleAARead(req,'history');}
