/**
 * The syllabus a student picks a topic from (docs/spec.md, "学习板块":
 * "学生挑知识点时可以查整份大纲"; board: Syllabus).
 *
 * Placeholder (docs/open.md): the names are the ones drawn on the board,
 * written from memory of the current syllabus, and need checking against
 * the guide before anyone relies on them. A topic's `id` is what is kept
 * with a student's pages, so it stays when a name is corrected.
 */

export interface SyllabusPart {
  id: string;
  name: string;
}

export interface SyllabusTopic {
  id: string;
  name: string;
  /** Taught at the higher level only. */
  higher?: boolean;
  /** Narrower topics inside this one. A student can explore one of them, or the topic as a whole. */
  parts?: SyllabusPart[];
}

export interface SyllabusGroup {
  id: string;
  name: string;
  topics: SyllabusTopic[];
}

export const SYLLABUS: SyllabusGroup[] = [
  {
    id: "space-time-and-motion",
    name: "Space, time and motion",
    topics: [
      { id: "kinematics", name: "Kinematics" },
      {
        id: "forces-and-momentum",
        name: "Forces and momentum",
        parts: [
          { id: "newtons-laws", name: "Newton's laws" },
          { id: "momentum-and-impulse", name: "Momentum and impulse" },
          { id: "circular-motion", name: "Circular motion" },
        ],
      },
      { id: "work-energy-and-power", name: "Work, energy and power" },
      { id: "rigid-body-mechanics", name: "Rigid body mechanics", higher: true },
      { id: "relativity", name: "Relativity", higher: true },
    ],
  },
  {
    id: "the-particulate-nature-of-matter",
    name: "The particulate nature of matter",
    topics: [
      { id: "thermal-energy-transfers", name: "Thermal energy transfers" },
      { id: "greenhouse-effect", name: "Greenhouse effect" },
      { id: "gas-laws", name: "Gas laws" },
      { id: "thermodynamics", name: "Thermodynamics", higher: true },
      { id: "current-and-circuits", name: "Current and circuits" },
    ],
  },
  {
    id: "wave-behaviour",
    name: "Wave behaviour",
    topics: [
      { id: "simple-harmonic-motion", name: "Simple harmonic motion" },
      { id: "wave-model", name: "Wave model" },
      { id: "wave-phenomena", name: "Wave phenomena" },
      { id: "standing-waves-and-resonance", name: "Standing waves and resonance" },
      { id: "doppler-effect", name: "Doppler effect" },
    ],
  },
  {
    id: "fields",
    name: "Fields",
    topics: [
      { id: "gravitational-fields", name: "Gravitational fields" },
      { id: "electric-and-magnetic-fields", name: "Electric and magnetic fields" },
      { id: "motion-in-electromagnetic-fields", name: "Motion in electromagnetic fields" },
      { id: "induction", name: "Induction", higher: true },
    ],
  },
  {
    id: "nuclear-and-quantum-physics",
    name: "Nuclear and quantum physics",
    topics: [
      { id: "structure-of-the-atom", name: "Structure of the atom" },
      { id: "quantum-physics", name: "Quantum physics", higher: true },
      { id: "radioactive-decay", name: "Radioactive decay" },
      { id: "fission", name: "Fission" },
      { id: "fusion-and-stars", name: "Fusion and stars" },
    ],
  },
];

/** A topic's id together with the ids of the narrower topics inside it. A part has only its own. */
export function topicsWithin(syllabus: readonly SyllabusGroup[], id: string): string[] {
  for (const group of syllabus) {
    const topic = group.topics.find((each) => each.id === id);
    if (topic) return [id, ...(topic.parts ?? []).map((part) => part.id)];
  }
  return [id];
}

/** A topic as it is found in the syllabus: its name and what it is part of, the nearest first. */
export interface FoundTopic {
  id: string;
  name: string;
  within: string[];
  higher: boolean;
}

/** Finds a topic, or a part of one, by its id. */
export function findTopic(syllabus: readonly SyllabusGroup[], id: string): FoundTopic | null {
  for (const group of syllabus) {
    for (const topic of group.topics) {
      const higher = topic.higher === true;
      if (topic.id === id) return { id, name: topic.name, within: [group.name], higher };
      const part = topic.parts?.find((each) => each.id === id);
      if (part) return { id, name: part.name, within: [topic.name, group.name], higher };
    }
  }
  return null;
}
