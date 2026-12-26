// The small skeleton that all people share. Order matters: a parent comes before its children.
export const BONES = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'L Clavicle', 'L UpperArm', 'L Forearm', 'L Hand', 'L Finger2', 'R Clavicle', 'R UpperArm', 'R Forearm', 'R Hand', 'R Finger2', 'L Thigh', 'L Calf', 'L Foot', 'R Thigh', 'R Calf', 'R Foot'];
export const PARENT = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 9, 3, 11, 12, 13, 14, 0, 16, 17, 0, 19, 20];
export const NB = BONES.length;
// the people in the file. k: 'f' woman, 'm' man, 'c' child; job: crew or pilot (else passenger)
export const CAST = [
  ['Female_Adult_01', 'f'], ['Female_Adult_03', 'f'], ['Female_Adult_05', 'f'], ['Female_Adult_07', 'f'], ['Female_Adult_08', 'f'], ['Female_Adult_14', 'f'], ['Female_Adult_06', 'f'],
  ['Male_Adult_02', 'm'], ['Male_Adult_03', 'm'], ['Male_Adult_08', 'm'], ['Male_Adult_12', 'm'], ['Male_Adult_14', 'm'], ['Male_Adult_16', 'm'], ['Male_Adult_20', 'm'],
  ['Female_Child_01', 'c'], ['Male_Child_01', 'c'], ['Business_Female_01', 'f', 'crew'], ['Business_Female_04', 'f', 'crew'], ['Business_Male_01', 'm', 'crew'], ['Business_Male_06', 'm', 'pilot'],
].map(([file, k, job]) => ({ file, k, job }));
export const ATLAS = { w: 896, h: 512, cols: 4, body: [0, 0, 512, 512], head: [512, 0, 384, 320], opacity: [512, 320, 384, 192] };
