import { startHost } from "../server/host.ts";

process.umask(0o077);
process.env.FIRSTCUT_ACCOUNT_DIR ??= "../.firstcut-host-rehearsal";
const host = await startHost(44175);
console.log("FIRSTCUT private hosting rehearsal on https://127.0.0.1:44175");
let stopping = false;
function stop() {
	if (stopping) return;
	stopping = true;
	void host.close();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
