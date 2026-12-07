import type { Category } from "./types";

export type Group = { id: string; name: string };

// Groups of categories. A category can be in more than one group.
export const GROUPS: Group[] = [
  { id: "stats", name: "Statistics" },
  { id: "ml", name: "Machine learning" },
  { id: "decisions", name: "Decisions and operations" },
  { id: "life", name: "Life sciences" },
  { id: "health", name: "Health and training" },
  { id: "research", name: "Research on research" },
];

// Categories with no groups set yet get these. Categories in neither list go under "Other".
const DEFAULT_MEMBERSHIP: Record<string, string[]> = {
  "stats-ml": ["stats", "ml"],
  sem: ["stats"],
  timeseries: ["stats"],
  causal: ["stats"],
  "prob-ml": ["ml"],
  unsupervised: ["ml"],
  infotheory: ["ml"],
  optimization: ["decisions"],
  warehouse: ["decisions"],
  chess: ["decisions"],
  genetics: ["life"],
  "stat-genetics": ["life"],
  neuro: ["life"],
  exercise: ["health"],
  lifting: ["health"],
  nutrition: ["health"],
  metascience: ["research"],
};

export const OTHER: Group = { id: "other", name: "Other" };

export function groupsOf(c: Pick<Category, "id" | "groups">): string[] {
  const g = (c.groups ?? DEFAULT_MEMBERSHIP[c.id] ?? []).filter((id) => GROUPS.some((x) => x.id === id));
  return g.length ? g : [OTHER.id];
}

/** Groups that have at least one of these categories, in display order. */
export function groupsWith(cats: Category[]): Group[] {
  const used = new Set(cats.flatMap(groupsOf));
  return [...GROUPS, OTHER].filter((g) => used.has(g.id));
}

/** Category filter values: "all", "g:" and one or more group ids, or one or more category ids. Lists are separated by commas. */
export function selectCategories(cats: Category[], filter?: string) {
  if (!filter || filter === "all") return cats;
  if (filter.startsWith("g:")) {
    const groups = new Set(filter.slice(2).split(","));
    return cats.filter((c) => groupsOf(c).some((g) => groups.has(g)));
  }
  const ids = new Set(filter.split(","));
  return cats.filter((c) => ids.has(c.id));
}

/**
 * Share of a mixed list each category should get: every group gets an equal share, split equally
 * among its categories. A category in two groups gets part of each group's share.
 */
export function categoryWeights(cats: Category[], onlyGroups?: Set<string>): Map<string, number> {
  const members = new Map<string, string[]>();
  for (const c of cats)
    for (const g of groupsOf(c)) if (!onlyGroups || onlyGroups.has(g)) members.set(g, [...(members.get(g) ?? []), c.id]);
  const w = new Map<string, number>();
  for (const ids of members.values()) for (const id of ids) w.set(id, (w.get(id) ?? 0) + 1 / (members.size * ids.length));
  return w;
}
