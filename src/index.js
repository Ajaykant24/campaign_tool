// Cloudflare Workers entry point. Hono's app object natively implements the
// Workers module interface ({ fetch(request, env, ctx) }), so `export default
// app` is the whole adapter — no Pages-specific handle() wrapper needed here
// (that one translates Pages' EventContext shape into Hono's; a plain Workers
// deploy already hands Hono exactly the shape it expects).
export { default } from "./lib/app.js";
