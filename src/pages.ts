/** The app's pages, by what's after the # in the address. */
const TITLES = {
  setup: "trendline",
  home: "trendline",
  days: "Logged days",
  settings: "Settings",
  backup: "Backup",
  import: "Import",
  past: "What trendline would have said",
  plan: "Day types and breaks",
  body: "Body",
  charts: "Charts",
  choose: "Main screen",
  week: "Work out a past week",
  feedback: "Feedback file",
};
export type PageName = keyof typeof TITLES;
export const titleFor = (page: PageName) => TITLES[page];

/** Anything it doesn't know is the main screen. */
export function pageAt(hash: string, isSetUp: boolean): PageName {
  const name = hash.slice(1);
  if (name === "backup") return name;
  if (!isSetUp) return "setup";
  return name !== "setup" && Object.hasOwn(TITLES, name) ? (name as PageName) : "home";
}

interface Item {
  page: PageName;
  label: string;
  /** The pages that are reached from it. */
  has: readonly PageName[];
}
/** The desktop menu, in the order of its number keys. */
export const MENU: readonly Item[] = [
  { page: "home", label: "Home", has: [] },
  { page: "days", label: "Log", has: ["import", "past", "week"] },
  { page: "charts", label: "Charts", has: [] },
  { page: "body", label: "Body", has: [] },
  { page: "plan", label: "Plan", has: [] },
  { page: "settings", label: "Settings", has: ["choose", "backup", "feedback"] },
];
