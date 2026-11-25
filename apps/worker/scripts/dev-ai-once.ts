/** Geliştirme: bekleyen mailleri bir kez AI hattından geçirir (AI_PROVIDER=mock ile ağsız). */
import { createProvider } from "@ai-panel/ai";
import { createDb } from "@ai-panel/db";
import { processPending } from "../src/ai/process";
import { createMailer } from "../src/notify/mailer";
import { runDigests, sendUnansweredAlerts, sendUrgentAlert } from "../src/notify/notify";

const db = createDb(undefined, { max: 4 });
const provider = createProvider();
const mailer = createMailer();
const deps = { db, mailer, provider, log: (m: string) => console.log(m) };
console.log("sağlayıcı:", provider?.name ?? "yok", "| smtp:", !!mailer);
const r = await processPending({ db, provider, log: console.log, onUrgent: (i) => sendUrgentAlert(deps, i) });
console.log("sonuç:", r);
if (process.argv.includes("--digest")) await runDigests(deps, new Date(), { force: true });
if (process.argv.includes("--alerts")) await sendUnansweredAlerts(deps);
process.exit(0);
