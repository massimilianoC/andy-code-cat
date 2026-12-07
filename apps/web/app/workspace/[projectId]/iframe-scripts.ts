/**
 * The workspace preview's inspect and edit scripts live in @andy-code-cat/contracts
 * (workspaceIframeScripts.ts), next to the server engine that consumes the edit operations they
 * produce (applyEditOps): one package holds both ends of the protocol, and the API's browser test
 * runs the real script against the real engine.
 */
export { PF_EDIT_SCRIPT, PF_INSPECT_SCRIPT } from "@andy-code-cat/contracts";
