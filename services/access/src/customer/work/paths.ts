// Where a line leads inside the workspace, as a path under its base address. The screens and the server say the same ones
// (docs/contracts/workspace.md, "Where a line leads").

export const PATHS = {
  team: (team: string) => `/ekipler/${team}`,
  case: (team: string, no: number) => `/ekipler/${team}/dosyalar/${no}`,
  report: (team: string, no: number) => `/ekipler/${team}/dosyalar/${no}/rapor`,
  run: (team: string, id: string) => `/ekipler/${team}/calismalar/${id}`,
  settings: (team: string) => `/ekipler/${team}/yapilandirma`,
  memory: "/hafiza",
  people: "/kisiler",
  setup: "/kurulum",
} as const;
