// A stand-in for the model of task 5.2, for the tests only: it gives the
// memories of the story the values the specification "Demo and interface
// design" needs (all in Product; the deploy a fact that meets no rule;
// the other two about another person). With it the tests reach the
// review and the reader's recall while the demo still runs on the
// placeholder. It is no classification and never runs in the page.
import type { Classifier } from "@knowledge-pods/memory";
import type { DemoClassification } from "../src/classification.ts";

const aboutOthers = ["Jonas", "Sarah"];

const storyClassifier: Classifier = ({ content }) =>
  Promise.resolve({
    facts: [
      {
        content,
        topic: "product",
        memoryType: "semantic",
        sensitivity: "low",
        confidence: 0.9,
        aboutOtherPerson: aboutOthers.some((name) => content.includes(name)),
        onwardSharing: "allowed",
        tags: [],
      },
    ],
  });

/** The classification of the model story, matching the preferences. */
export const storyClassification: DemoClassification = {
  classifier: storyClassifier,
  classifierMismatch: false,
  placeholder: false,
};
