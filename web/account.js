// Shared by Photo to Ads and Model Arena: checks the pasted Magic Hour key and shows its plan and credits.
// The key goes only to this site's /api/account, which asks Magic Hour and stores nothing.
window.AdLabAccount = (() => {
  let info = null, seq = 0, timer = 0;

  // why this account can't run a model at a resolution ("" = it can, or we don't know yet)
  function blocked(model, resolution) {
    if (!info || info.tier !== "free") return "";
    if (!model.free) return "needs a paid plan";
    return resolution === "480p" ? "" : "480p only on the free plan";
  }
  // "" when there's enough; an account that refills itself is never reported as short
  function short(need) {
    if (!info || info.auto_reload || need <= info.credits) return "";
    return `This needs about ${need.toLocaleString()} credits, but this account has ${info.credits.toLocaleString()}.`;
  }
  function describe() {
    const c = `${info.credits.toLocaleString()} credits`;
    if (info.past_due) return ["bad", `Your last subscription payment failed, so Magic Hour is treating this account as free (${c}). Update your payment at magichour.ai to use every model.`];
    if (info.tier === "free") return ["bad", `This key is on the free plan (${c}), so only LTX 2.5, MiniMax H3 and Wan 2.2 work, at 480p. If you pay for a plan, this key is probably from a different Magic Hour account. Credit packs alone don't unlock the other models.`];
    return ["ok", `${info.plan || info.tier[0].toUpperCase() + info.tier.slice(1)} plan, ${c}. Every model is available.`];
  }
  async function check(input, box, onChange) {
    const key = input.value.trim(), mine = ++seq;
    const show = (kind, text) => { box.textContent = text; box.dataset.kind = kind; };
    if (key.length < 10) { info = null; show("", ""); return onChange(); }
    show("", "Checking your plan and credits…");
    let next = null, msg;
    try {
      const r = await fetch("/api/account", { headers: { "x-magic-hour-key": key } });
      const d = await r.json().catch(() => ({}));
      if (r.ok) next = d;
      else msg = r.status === 401 ? ["bad", "Magic Hour didn't accept this key. Copy it again, or make a new one at magichour.ai/developer."]
        : ["", "Couldn't check your plan right now. You can still try to run."];
    } catch { msg = ["", "Couldn't check your plan right now. You can still try to run."]; }
    if (mine !== seq) return;   // a newer key was typed meanwhile
    info = next; show(...(msg || describe())); onChange();
  }
  function watch(input, box, onChange) {
    const go = () => check(input, box, onChange);
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(go, 500); });
    return go;   // call it to refresh the balance
  }
  return { watch, blocked, short, get info() { return info; } };
})();
