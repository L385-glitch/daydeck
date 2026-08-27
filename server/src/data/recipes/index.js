import { BREAKFAST } from './breakfast.js';
import { LUNCH } from './lunch.js';
import { DINNER } from './dinner.js';
import { SNACKS } from './snacks.js';

export const SEED_RECIPES = [...BREAKFAST, ...LUNCH, ...DINNER, ...SNACKS];

export const CATEGORIES = ['breakfast', 'lunch', 'dinner', 'snack'];

export const DIETS = ['omnivore', 'flexitarian', 'pescatarian', 'vegetarian', 'vegan', 'keto'];

export const ALLERGENS = ['gluten', 'dairy', 'egg', 'nuts', 'fish', 'shellfish', 'soy', 'sesame', 'mustard'];

export const CUISINES = [
  { id: 'italian', label: 'Italian' },
  { id: 'swiss', label: 'Swiss' },
  { id: 'asian', label: 'Asian' },
  { id: 'thai', label: 'Thai' },
  { id: 'japanese', label: 'Japanese' },
  { id: 'mediterranean', label: 'Mediterranean' },
  { id: 'greek', label: 'Greek' },
  { id: 'middle_eastern', label: 'Middle Eastern' },
  { id: 'indian', label: 'Indian' },
  { id: 'mexican', label: 'Mexican' },
  { id: 'french', label: 'French' },
  { id: 'german', label: 'German' },
  { id: 'american', label: 'American' },
];

export const HEALTH_GOALS = ['lose', 'maintain', 'gain', 'general'];

export const ACTIVITY_LEVELS = ['sedentary', 'light', 'moderate', 'active'];

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

export const PANTRY_SUGGESTIONS = [
  'olive oil', 'vegetable oil', 'salt', 'pepper', 'flour', 'rice', 'eggs', 'butter',
  'sugar', 'onion', 'garlic', 'cumin', 'paprika', 'soy sauce', 'honey', 'maple syrup',
];

export const DEFAULT_PREFS = {
  onboarded: false,
  health_goal: 'maintain',
  sex: 'male',
  age: 21,
  weight: 75,
  height: 180,
  activity: 'moderate',
  meal_types: ['breakfast', 'lunch', 'dinner'],
  snacks: true,
  diet: 'omnivore',
  allergies: [],
  max_minutes: 45,
  mealprep: false,
  mealprep_days: 3,
  pantry: ['olive oil', 'salt'],
  seasonal: true,
  favorite_cuisines: [],
  never: [],
};
