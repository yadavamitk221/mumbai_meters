// Passenger chatter. {dest} is replaced with the destination name.
export const REQUEST = [
  'Bhaiya, {dest} chaloge?',
  '{dest}. Jaldi, please — I am already late.',
  'Boss, {dest} le lo. Meter se!',
  '{dest} jaana hai. Shortcut pata hai na?',
  'Drop me at {dest}. And no rash driving, haan.',
  'Chalo, {dest}. Office ka time ho gaya.',
  '{dest}, and put the meter down properly.',
  'Kaka, {dest}? Traffic toh hoga hi.',
];
export const CRASH = ['Arre! Sambhal ke, bhaiya!', 'Aaram se! Gaadi tumhari hai, jaan meri.', 'Oho! License kahan se mila?', 'Dheere, dheere! I want to reach alive.'];
export const HURRY = ['Thoda jaldi karo, yaar.', 'Signal pe so gaye kya?', 'My meeting will be over by the time we reach.'];
export const HAPPY = ['Ekdum first class! Keep the change.', 'Bahut badhiya. Shukriya, bhaiya.', 'Smooth ride. Mumbai needs more drivers like you.', 'On time! Yeh lo, chai ke liye.'];
export const OKAY = ['Theek hai. Yeh lo paisa.', 'Pahunch gaye, bas. Dhanyavaad.', 'Chalo, kaam ho gaya.'];
export const LATE = ['Itna late! Sirf meter ka paisa milega.', 'I could have walked faster. Yeh lo.', 'Next time local train hi pakdunga.'];
export const GAVE_UP = ['Bas, main utar raha hoon. Paidal jaldi pahunchunga!', 'Forget it. I will take the train.'];
export const pick = (arr: string[], r: number) => arr[Math.floor(r * arr.length) % arr.length];
