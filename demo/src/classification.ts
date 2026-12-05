// The classification the demo runs on, in one place for the page and the
// reset script (ADR-0051). Until the model of task 5.2 it is the
// placeholder of task 3.2, which holds every memory back without a
// topic; the page then says so under the memory server (specification
// "Demo and interface design", "The story on the placeholder"). No
// classification is configured yet, which the memory server reports as
// a mismatch (specification 1.4).
import { placeholderClassifier, type Classifier } from "@knowledge-pods/memory";

export interface DemoClassification {
  classifier: Classifier;
  classifierMismatch: boolean;
  /** The placeholder: the page labels the memory server. */
  placeholder: boolean;
}

export const classification: DemoClassification = {
  classifier: placeholderClassifier,
  classifierMismatch: true,
  placeholder: true,
};
