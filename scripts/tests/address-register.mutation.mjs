/*
 * Mutation tests for address-register.test.mjs.
 *
 * Run: node scripts/tests/address-register.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const EL = "messages/el.json";
const MUTANTS = [
  { name: "«με τα λόγια σας»", file: EL, from: "Περίγραψε την ταινία, με τα λόγια σου", to: "Περίγραψε την ταινία, με τα λόγια σας", expect: "no Greek string says «σας» to the reader" },
  { name: "«Περιγράψτε»", file: EL, from: "Περίγραψε την αλλαγή, με τα λόγια σου", to: "Περιγράψτε την αλλαγή, με τα λόγια σου", expect: "no Greek string says «σας» to the reader" },
  { name: "«Πρέπει να αποδεχτείτε»", file: EL, from: "Διάλεξε κωδικό που πληροί όλες τις παραπάνω προϋποθέσεις.", to: "Πρέπει να αποδεχτείτε έναν κωδικό που πληροί όλες τις παραπάνω προϋποθέσεις.", expect: "no Greek string addresses the reader in the polite plural" },
  { name: "both in one sentence", file: EL, from: "Διάλεξε κωδικό που πληροί όλες τις παρακάτω προϋποθέσεις.", to: "Διάλεξε κωδικό, και πρέπει να δεχτείτε όλες τις παρακάτω προϋποθέσεις.", expect: "no Greek string mixes the two" },
  { name: "an exception that is not one", file: EL, from: "Καλώς ήρθατε. Σήμερα σας δείχνουμε τη νέα μας συλλογή.", to: "Καλώς ήρθες. Σήμερα δείχνουμε τη νέα μας συλλογή.", expect: "every exception is still one" },
];

runMutations({ name: "address-register", gate: "scripts/tests/address-register.test.mjs", targets: [EL], mutants: MUTANTS });
