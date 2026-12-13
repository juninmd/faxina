import { GlobalRegistrator } from "@happy-dom/global-registrator";

// One DOM for the whole `bun test` run (preloaded from bunfig.toml): registering it per file
// breaks, because some globals cannot be redefined once a file has replaced them.
GlobalRegistrator.register({ url: "http://localhost/" });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
