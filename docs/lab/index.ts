// The Lab: one file a study (each <slug>.ts), listed here in the order the Lab shows them.
import { study as fileRouting } from "./file-routing";
import { study as apiRoutes } from "./api-routes";
import { study as typedRoutes } from "./typed-routes";
import { study as layoutData } from "./layout-data";
import { study as middleware } from "./middleware";
import { study as middlewareAfter } from "./middleware-after";
import { study as serverFunctions } from "./server-functions";
import { study as resourceServerFunctions } from "./resource-server-functions";
import { study as formResults } from "./form-results";
import { study as hmr } from "./hmr";
import { study as styles } from "./styles";
import { study as prerender } from "./prerender";
import { study as outsideBun } from "./outside-bun";
import { study as env } from "./env";
import { study as pageTransitions } from "./page-transitions";
import { study as websockets } from "./websockets";
import { study as elementTransitions } from "./element-transitions";
import { study as testing } from "./testing";
import { study as sessions } from "./sessions";
import { study as i18n } from "./i18n";
import { study as serverFunctionInput } from "./server-function-input";
import { study as staticExport } from "./static-export";
import { study as sitemap } from "./sitemap";
import { study as errorOverlay } from "./error-overlay";
import { study as lessJavascript } from "./less-javascript";
import { study as splitByExport } from "./split-by-export";
import { study as fonts } from "./fonts";
import { study as audio } from "./audio";
import { study as deployTargets } from "./deploy-targets";
import { study as socketsAnywhere } from "./sockets-anywhere";
import { study as socketRooms } from "./socket-rooms";
import { study as sessionStores } from "./session-stores";
import { study as afterResponse } from "./after-response";
import { study as dialogPopover } from "./dialog-popover";

export * from "./types";
import type { Feature } from "./types";

export const FEATURES: Feature[] = [
  fileRouting,
  apiRoutes,
  typedRoutes,
  layoutData,
  middleware,
  middlewareAfter,
  serverFunctions,
  resourceServerFunctions,
  formResults,
  hmr,
  styles,
  prerender,
  outsideBun,
  env,
  pageTransitions,
  websockets,
  elementTransitions,
  testing,
  sessions,
  i18n,
  serverFunctionInput,
  staticExport,
  sitemap,
  errorOverlay,
  lessJavascript,
  splitByExport,
  fonts,
  audio,
  deployTargets,
  socketsAnywhere,
  socketRooms,
  sessionStores,
  afterResponse,
  dialogPopover,
];
