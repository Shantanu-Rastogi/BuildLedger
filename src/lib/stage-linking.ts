/** Works out which tower milestone each stage of a contract belongs to. Shared by the server and the review screen. */

export interface LinkableMilestone {
  id: string;
  name: string;
  orderIndex: number;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Exact name first, then a partial name match, then the stage in the same position. */
export function linkMilestone<M extends LinkableMilestone>(
  stageName: string,
  stageOrder: number,
  milestones: M[],
  used: Set<string>
): M | null {
  const target = normalize(stageName);
  const free = milestones.filter((m) => !used.has(m.id));

  const exact = free.find((m) => normalize(m.name) === target);
  if (exact) return exact;

  if (target.length >= 6) {
    const partial = free.find((m) => {
      const name = normalize(m.name);
      return name.includes(target) || target.includes(name);
    });
    if (partial) return partial;
  }

  return free.find((m) => m.orderIndex === stageOrder) ?? null;
}

/** Links every stage of a schedule in order, never using the same milestone twice. */
export function linkSchedule<M extends LinkableMilestone>(
  rows: Array<{ stageName: string }>,
  milestones: M[]
): Array<M | null> {
  const used = new Set<string>();
  return rows.map((row, index) => {
    const match = linkMilestone(row.stageName, index + 1, milestones, used);
    if (match) used.add(match.id);
    return match;
  });
}
