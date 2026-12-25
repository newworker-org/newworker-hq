// Every page of the workspace and its address under /c/alan. One line a page.

import type { ReactNode } from "react";
import { CasePage } from "./case/CasePage.js";
import { Home } from "./pages/Home.js";
import { Cases } from "./team/Cases.js";
import { Overview } from "./team/Overview.js";

export const PAGES: [path: string, page: () => ReactNode][] = [
  ["/", Home],
  ["/ekipler/$team", Overview],
  ["/ekipler/$team/dosyalar", Cases],
  ["/ekipler/$team/dosyalar/$no", CasePage],
  ["/ekipler/$team/dosyalar/$no/$tab", CasePage],
];
