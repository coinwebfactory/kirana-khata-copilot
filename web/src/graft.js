// The ONLY integration code: import the generated Graft and point it at the Gateway.
// Package name comes from the Vision install command (http://localhost:<port>/GV).
import { Ledger, GraftConfig } from "@graft/npm-khata-ledger";
GraftConfig.host = import.meta.env.VITE_LEDGER_HOST || "ws://localhost:8070/ws";
export { Ledger };
