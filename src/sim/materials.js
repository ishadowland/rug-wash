/**
 * 地毯材质与物理抗性 HP（issue #1）。
 * HP 由材质决定；对不同的清洁剂有不同敏感度（乘到 HP 磨损上）。
 */
export const MATERIALS = {
  sisal: { id: 'sisal', name: '剑麻', hp: 90, sensitivity: { general: 1.0, orange: 1.1, oxygen: 1.5 } },
  wool: { id: 'wool', name: '羊毛', hp: 110, sensitivity: { general: 1.0, orange: 1.2, oxygen: 1.6 } },
  blend: { id: 'blend', name: '混纺', hp: 100, sensitivity: { general: 1.0, orange: 1.15, oxygen: 1.35 } },
  shag: { id: 'shag', name: '化纤长毛绒', hp: 120, sensitivity: { general: 0.8, orange: 0.85, oxygen: 1.0 } },
  oldwool: { id: 'oldwool', name: '老羊毛', hp: 80, sensitivity: { general: 1.15, orange: 1.3, oxygen: 1.9 } },
  heavywool: { id: 'heavywool', name: '加厚羊毛', hp: 140, sensitivity: { general: 0.9, orange: 1.05, oxygen: 1.25 } },
  // 汽车脚垫：PET 橡胶绒面，物理抗性很高，对通用清洁剂几乎无损，
  // 但用强力清洁剂代价极高（issue #2）
  pet: { id: 'pet', name: 'PET 汽车脚垫', hp: 170, sensitivity: { general: 0.35, orange: 2.2, oxygen: 3.2 } },
};

export function getMaterial(id) {
  return MATERIALS[id] || MATERIALS.wool;
}

export function materialSensitivity(materialId, detergentId) {
  const m = getMaterial(materialId);
  const s = m.sensitivity[detergentId];
  return Number.isFinite(s) ? s : 1;
}
