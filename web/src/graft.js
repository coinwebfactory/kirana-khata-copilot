// The ONLY integration code: import the generated Graft and point it at the Gateway.
// Gateway address: ?gw=wss://host/ws (remembered), else ws://localhost:8070/ws (the demo laptop).
import { Ledger, GraftConfig } from "@graft/npm-khata-ledger";
const gw = new URLSearchParams(location.search).get("gw");
if (gw) localStorage.setItem("gw", gw);
GraftConfig.host = localStorage.getItem("gw") || import.meta.env.VITE_LEDGER_HOST || "ws://localhost:8070/ws";
export const GATEWAY = GraftConfig.host;
export { Ledger };
