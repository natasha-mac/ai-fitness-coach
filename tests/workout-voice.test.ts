import { describe, expect, it } from "vitest";
import { buildVoiceWorkoutPayload } from "@/lib/logs";

const plan = [
  { name: "Squat", sets: 3, reps: "10" },
  { name: "Bench press", sets: 3, reps: "8" },
  { name: "Plank", sets: 3, reps: "30 sec" },
];

describe("buildVoiceWorkoutPayload", () => {
  it("merges spoken numbers onto the matching planned exercise and marks it done", () => {
    const payload = buildVoiceWorkoutPayload({
      planTitle: "Full body",
      planExercises: plan,
      spoken: [{ name: "squat", sets: 3, reps: "12", weight_kg: 20 }],
      completedAll: false,
    });
    const squat = payload.exercises.find((e) => e.name === "Squat")!;
    expect(squat.done).toBe(true);
    expect(squat.sets).toBe(3);
    expect(squat.reps).toBe("12");
    expect(squat.weight_kg).toBe(20);
    expect(squat.prescribed).toBe("3 x 10"); // plan target preserved for comparison
    // Unmentioned exercises stay untouched and not done.
    expect(payload.exercises.find((e) => e.name === "Plank")!.done).toBe(false);
  });

  it("appends a spoken exercise that isn't in the plan", () => {
    const payload = buildVoiceWorkoutPayload({
      planExercises: plan,
      spoken: [{ name: "Bicep curl", sets: 4, reps: "10", weight_kg: 7.5 }],
      completedAll: false,
    });
    const curl = payload.exercises.find((e) => e.name === "Bicep curl");
    expect(curl).toBeDefined();
    expect(curl!.done).toBe(true);
    expect(curl!.prescribed).toBe("logged by voice");
    expect(payload.exercises).toHaveLength(4);
  });

  it("marks everything done when completed_all and no specifics given", () => {
    const payload = buildVoiceWorkoutPayload({
      planExercises: plan,
      spoken: null,
      completedAll: true,
      note: "felt strong",
    });
    expect(payload.exercises.every((e) => e.done)).toBe(true);
    expect(payload.note).toBe("felt strong");
  });

  it("builds a standalone workout when there is no plan for the day", () => {
    const payload = buildVoiceWorkoutPayload({
      planExercises: undefined,
      spoken: [{ name: "Deadlift", sets: 5, reps: "5", weight_kg: 60 }],
      completedAll: false,
    });
    expect(payload.title).toBe("Workout");
    expect(payload.exercises).toHaveLength(1);
    expect(payload.exercises[0]).toMatchObject({
      name: "Deadlift",
      done: true,
      sets: 5,
      weight_kg: 60,
    });
  });

  it("drops an empty note to undefined", () => {
    const payload = buildVoiceWorkoutPayload({
      planExercises: plan,
      spoken: null,
      completedAll: true,
      note: "   ",
    });
    expect(payload.note).toBeUndefined();
  });
});
