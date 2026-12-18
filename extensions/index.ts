import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerQuotaAutocomplete, registerQuotasCommand } from "./command";

export default function (pi: ExtensionAPI) {
	registerQuotasCommand(pi);
	registerQuotaAutocomplete(pi);
}
