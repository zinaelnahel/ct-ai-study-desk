// Interactive trainers: confusion-matrix metrics (AI-3.3.1) and a perceptron (HO-3.4.2).

const round = (value, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

// Returns percentages (F1 on the same 0–100 scale); null where a metric is undefined (division by zero).
export function confusionMetrics({tp, fp, fn, tn}) {
  for (const value of [tp, fp, fn, tn]) {
    if (!Number.isInteger(value) || value < 0) throw new RangeError('Counts must be whole numbers of 0 or more');
  }
  const total = tp + fp + fn + tn;
  const accuracy = total ? (tp + tn) / total * 100 : null;
  const precision = tp + fp ? tp / (tp + fp) * 100 : null;
  const recall = tp + fn ? tp / (tp + fn) * 100 : null;
  const f1 = precision !== null && recall !== null && precision + recall ? 2 * precision * recall / (precision + recall) : null;
  return {
    total,
    accuracy: accuracy === null ? null : round(accuracy),
    precision: precision === null ? null : round(precision),
    recall: recall === null ? null : round(recall),
    f1: f1 === null ? null : round(f1),
  };
}

// Small deterministic random generator so generated exercises are reproducible.
export function seededRandom(seed = 1) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

export function randomMatrix(random = Math.random) {
  const pick = (min, max) => min + Math.floor(random() * (max - min + 1));
  return {tp: pick(5, 90), fp: pick(1, 40), fn: pick(1, 40), tn: pick(5, 120)};
}

export const LOGIC_GATES = Object.freeze({
  AND: [[0, 0, 0], [0, 1, 0], [1, 0, 0], [1, 1, 1]],
  OR: [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 1]],
  XOR: [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 0]],
});

const step = value => (value >= 0 ? 1 : 0);

export function predict({weights, bias}, inputs) {
  return step(inputs.reduce((sum, input, index) => sum + input * weights[index], bias));
}

// Classic perceptron learning rule. Returns the history of every epoch so the UI can replay training.
export function trainPerceptron(rows, {learningRate = 0.1, maxEpochs = 25, initial = {weights: [0, 0], bias: 0}} = {}) {
  let weights = [...initial.weights];
  let bias = initial.bias;
  const history = [];
  for (let epoch = 1; epoch <= maxEpochs; epoch++) {
    let errors = 0;
    for (const row of rows) {
      const inputs = row.slice(0, -1);
      const target = row.at(-1);
      const error = target - predict({weights, bias}, inputs);
      if (error) {
        errors++;
        weights = weights.map((weight, index) => round(weight + learningRate * error * inputs[index], 6));
        bias = round(bias + learningRate * error, 6);
      }
    }
    history.push({epoch, weights: [...weights], bias, errors});
    if (!errors) return {weights, bias, epochs: epoch, converged: true, history};
  }
  return {weights, bias, epochs: maxEpochs, converged: false, history};
}
