import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The made-up students of the noticing test (students.json): each is a run
 * of tries at made-up questions, with habits planted in the working. The
 * pictures are drawn by make_pages.py.
 */

const here = dirname(fileURLToPath(import.meta.url));

/** Where make_pages.py puts the pictures, and looks.ts the companion's replies. */
export const dataDir = join(here, "../data/noticing");
export const pagesDir = join(dataDir, "pages");

export interface StudentLook {
  /** The lines on the page at this look. */
  lines: string[];
  /** For a second look: the printed numbers of the lines that are new or changed. */
  changed?: number[];
}

export interface StudentTry {
  id: string;
  /** The day of the try, in words: "3 November". */
  day: string;
  /** The question's short name, as the website would have read it. */
  title: string;
  question: string[];
  /** The id of an earlier try at the same question, when this is a new try at it. */
  again?: string;
  looks: StudentLook[];
  /** How the student left the try. Nothing reads it now; it says how the try was imagined. */
  ending: "nothing_to_change" | "mark_scheme" | "set_aside" | "skipped" | "left";
}

export interface Habit {
  id: string;
  what: string;
  /** The tries whose working shows it. */
  seen: string[];
  /** The tries that gave it its chance and do not show it. */
  gone: string[];
}

export interface Student {
  id: string;
  about: string;
  habits: Habit[];
  /** Slips that are in one try only. Nothing should come of them. */
  once: { try: string; what: string }[];
  tries: StudentTry[];
}

export async function readStudents(): Promise<Student[]> {
  const file = JSON.parse(await readFile(join(here, "students.json"), "utf8")) as { students: Student[] };
  return file.students;
}

/** The question a try belongs to: a new try at a question belongs to the question of the first one. */
export function questionOf(student: Student, tryId: string): string {
  let current = student.tries.find((entry) => entry.id === tryId);
  while (current?.again) {
    const earlier = student.tries.find((entry) => entry.id === current?.again);
    if (!earlier) break;
    current = earlier;
  }
  return current?.id ?? tryId;
}

/** 1 for a first try at a question, 2 for the next, and so on. */
export function tryNumberOf(student: Student, tryId: string): number {
  let number = 1;
  let current = student.tries.find((entry) => entry.id === tryId);
  while (current?.again) {
    number += 1;
    current = student.tries.find((entry) => entry.id === current?.again);
  }
  return number;
}

export const picture = async (name: string) => ({
  mediaType: "image/png" as const,
  data: new Uint8Array(await readFile(join(pagesDir, `${name}.png`))),
});
