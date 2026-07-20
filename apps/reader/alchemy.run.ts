import alchemy from "alchemy";
import { Nuxt } from "alchemy/cloudflare";
import { storage } from "../../alchemy.run.ts";

const app = await alchemy("reader");

export const reader = await Nuxt("reader", {
  name: `skald-scan-${app.stage}-reader`,
  bindings: {
    STORAGE: storage,
  },
});

await app.finalize();
