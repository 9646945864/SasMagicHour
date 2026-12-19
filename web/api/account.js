// GET  ->  { tier, plan, credits, past_due, auto_reload }
// What the visitor's Magic Hour key can run, so the pages can say why a model won't work before spending
// anything. Free to call. The account's email and id are deliberately not passed on.
import { route, getKey, mh } from "./_mh.js";

export default route({
  GET: async (req) => {
    const a = await mh(getKey(req), "/v1/account");
    return {
      tier: a.tier || "free",
      plan: a.subscription?.name || null,
      credits: Number(a.credits) || 0,
      past_due: a.subscription?.status === "past_due",
      auto_reload: a.auto_reload?.status === "active",
    };
  },
});
