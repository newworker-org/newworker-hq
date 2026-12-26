// Every page of the workspace and its address under /c/alan. One line a page.

import type { ReactNode } from "react";
import { CasePage } from "./case/CasePage.js";
import { Approvals } from "./pages/Approvals.js";
import { Catalogue } from "./pages/Catalogue.js";
import { Connections } from "./pages/Connections.js";
import { Home } from "./pages/Home.js";
import { Log } from "./pages/Log.js";
import { Memory } from "./pages/Memory.js";
import { People } from "./pages/People.js";
import { Settings } from "./pages/Settings.js";
import { System } from "./pages/System.js";
import { Usage } from "./pages/Usage.js";
import { Report } from "./report/Report.js";
import { RunPage } from "./run/RunPage.js";
import { Config } from "./setup/Config.js";
import { First } from "./setup/First.js";
import { Start } from "./setup/Start.js";
import { Cases } from "./team/Cases.js";
import { Outputs } from "./team/Outputs.js";
import { Overview } from "./team/Overview.js";
import { Performance } from "./team/Performance.js";
import { Runs } from "./team/Runs.js";

export const PAGES: [path: string, page: () => ReactNode][] = [
  ["/ekipler/$team/baslat", Start],
  ["/ekipler/$team/yapilandirma", Config],
  ["/ekipler/$team/yapilandirma/$section", Config],
  ["/", Home],
  ["/kurulum", First],
  ["/onaylar", Approvals],
  ["/onaylar/$id", Approvals],
  ["/hafiza", Memory],
  ["/kayitlar", Log],
  ["/sistem", System],
  ["/sistem/$product", System],
  ["/ekip-ekle", Catalogue],
  ["/kullanim", Usage],
  ["/kisiler", People],
  ["/baglantilar", Connections],
  ["/ayarlar", Settings],
  ["/ekipler/$team", Overview],
  ["/ekipler/$team/dosyalar", Cases],
  ["/ekipler/$team/dosyalar/$no", CasePage],
  ["/ekipler/$team/dosyalar/$no/$tab", CasePage],
  ["/ekipler/$team/dosyalar/$no/rapor", Report],
  ["/ekipler/$team/calismalar", Runs],
  ["/ekipler/$team/calismalar/$id", RunPage],
  ["/ekipler/$team/ciktilar", Outputs],
  ["/ekipler/$team/performans", Performance],
];
