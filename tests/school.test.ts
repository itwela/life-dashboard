import { describe, expect, test } from "vitest";
import { goalOf, nameOf, subjectOf } from "../app/dashboard/components/school/logic";
import { cityOf, colorOf, districtOf, type Pt } from "../app/dashboard/components/school/city";

describe("a class name", () => {
  test("splits into its code and its title, whichever comes first", () => {
    expect(nameOf("Version Control – D197")).toEqual({ code: "D197", title: "Version Control" });
    expect(nameOf("C955 Applied Probability")).toEqual({ code: "C955", title: "Applied Probability" });
    expect(nameOf("Scripting and Programming - Foundations – D278")).toEqual({ code: "D278", title: "Scripting and Programming - Foundations" });
    expect(nameOf("Pottery")).toEqual({ code: "", title: "Pottery" });
  });
});

describe("a class's icon", () => {
  test.each([
    ["Introduction to Programming in Python", "snake"],
    ["JavaScript Programming", "braces"],
    ["Java Fundamentals", "coffee"],
    ["Scripting and Programming - Foundations", "terminal"],
    ["Web Development Foundations", "browser"],
    ["Front-End Web Development", "layout"],
    ["Back-End Programming", "server"],
    ["User Interface Design", "brush"],
    ["User Experience Design", "tap"],
    ["Data Management - Foundations", "database"],
    ["Data Management - Applications", "table"],
    ["Data Structures and Algorithms I", "tree"],
    ["Network and Security - Foundations", "lock"],
    ["Software Security and Testing", "lock"],
    ["Software Design and Quality Assurance", "bug"],
    ["Hardware and Operating Systems Essentials", "chip"],
    ["Mobile Application Development (Android)", "phone"],
    ["Business of IT - Project Management", "board"],
    ["Business of IT - Applications", "briefcase"],
    ["IT Leadership Foundations", "flag"],
    ["Introduction to IT", "desktop"],
    ["Introduction to Systems Thinking", "puzzle"],
    ["Ethics in Technology", "scales"],
    ["American Politics and the US Constitution", "capitol"],
    ["Introduction to Physical and Human Geography", "globe"],
    ["Natural Science Lab", "flask"],
    ["Health, Fitness, and Wellness", "heart"],
    ["Applied Probability and Statistics", "dice"],
    ["Applied Algebra", "math"],
    ["Composition: Successful Self-Expression", "pen"],
    ["Technical Communication", "speech"],
    ["Software Engineering", "gear"],
    ["Software Engineering Capstone", "trophy"],
    ["Pottery", "book"],
  ])("%s: %s", (name, icon) => expect(subjectOf(name)).toBe(icon));

  test("every part of the city has a colour of its own", () => {
    const names = ["Java", "JavaScript", "Data", "Business", "Network", "Python", "Algebra", "Capstone"];
    expect(new Set(names.map(districtOf)).size).toBe(names.length);
    expect(new Set(names.map(colorOf)).size).toBe(names.length);
  });
});

describe("the goal of a class", () => {
  const today = "2030-05-10";
  const events = [
    { title: "🎯 WGU Z404 Glass Blowing: finish PA (target)", date: "2030-08-01" },
    { title: "🎯 WGU Z101 Pottery: pass OA (target)", date: "2030-05-20" },
    { title: "📚 Z101 study block, 3:00–4:00 PM ET", date: "2030-05-11" },
    { title: "🎯 WGU Z202 Weaving: finish PA (target)", date: "2030-05-03", status: "done" as const },
    { title: "🎯 WGU Z303 Woodwork: finish PA (target)", date: "2030-05-07" },
    { title: "🎯 Z505 Printing: pass OA (target)", date: "2030-07-01", outcome: "cancelled" as const },
  ];

  test("is the next target on the calendar, not a study block", () => {
    expect(goalOf("Z101", events, today)).toEqual({ what: "Pass OA", date: "2030-05-20", days: 10 });
  });

  test("a target that passed without being ticked off still counts", () => {
    expect(goalOf("Z303", events, today)).toEqual({ what: "Finish PA", date: "2030-05-07", days: -3 });
  });

  test("is nothing when it is done, called off, or not planned", () => {
    expect(goalOf("Z202", events, today)).toBeNull();
    expect(goalOf("Z505", events, today)).toBeNull();
    expect(goalOf("Z999", events, today)).toBeNull();
    expect(goalOf("", events, today)).toBeNull();
  });
});

describe("the city", () => {
  const area = (p: Pt[]) => Math.abs(p.reduce((sum, [x, y], i) => { const [nx, ny] = p[(i + 1) % p.length]; return sum + x * ny - nx * y; }, 0)) / 2;
  const course = (id: string, name: string, creditUnits: number, status: "completed" | "in_progress" | "not_started") => ({ _id: id, name, creditUnits, status });
  const courses = [
    course("a", "Java for Beginners – Z110", 3, "not_started"),
    course("b", "JavaScript Games – Z120", 3, "completed"),
    course("c", "Welcome Week – ZERO1", 0, "completed"),
    course("d", "Pottery – Z101", 3, "completed"),
    course("e", "Weaving – Z202", 6, "not_started"),
    course("f", "Glass Blowing – Z404", 3, "in_progress"),
  ];

  test("puts a class with others like it", () => {
    const where = (name: string) => districtOf(name);
    expect(where("Java Frameworks")).toBe("Java Hills");
    expect(where("JavaScript Programming")).toBe("Web Beach");
    expect(where("Software Security and Testing")).toBe("Server City");
    expect(where("IT Leadership Foundations")).toBe("Business Bay");
    expect(where("Introduction to IT")).toBe("Server City");
    expect(where("Data Structures and Algorithms I")).toBe("Data Docks");
    expect(where("Software Engineering")).toBe("Code Heights");
    expect(where("Software Engineering Capstone")).toBe("Capstone Key");
    expect(where("Pottery")).toBe("Gen Ed Gardens");
  });

  test("gives every class one block, even one worth no credits", () => {
    const blocks = cityOf(courses).flatMap((d) => d.blocks);
    expect(blocks.map((b) => b.id).sort()).toEqual(["a", "b", "c", "d", "e", "f"]);
    for (const b of blocks) expect(area(b.shape)).toBeGreaterThan(200);
  });

  test("a class worth twice the credits gets about twice the ground", () => {
    const gen = cityOf(courses).find((d) => d.name === "Gen Ed Gardens")!.blocks;
    const of = (id: string) => area(gen.find((b) => b.id === id)!.shape);
    expect(of("e") / of("d")).toBeGreaterThan(1.6);
    expect(of("e") / of("d")).toBeLessThan(2.5);
  });

  test("passed classes sit together, then the ones going on, then the rest", () => {
    const gen = cityOf(courses).find((d) => d.name === "Gen Ed Gardens")!.blocks;
    expect(gen.map((b) => b.status)).toEqual(["completed", "completed", "in_progress", "not_started"]);
  });

  test("a district is dark until something in it has started", () => {
    const city = cityOf(courses);
    expect(city.find((d) => d.name === "Java Hills")!.open).toBe(false);
    expect(city.find((d) => d.name === "Web Beach")!.open).toBe(true);
  });

  test("looks the same every time it is drawn", () => {
    expect(cityOf(courses)).toEqual(cityOf(courses));
  });
});
