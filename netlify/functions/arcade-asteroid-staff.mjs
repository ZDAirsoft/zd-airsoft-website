import {handleAAStaff} from './arcade-asteroid-service.mjs';
export const config={path:'/arcade/api/asteroid-staff'};
export default function handler(req){return handleAAStaff(req)}
