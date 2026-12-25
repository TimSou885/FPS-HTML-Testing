export { createPlayerInput } from './input/player-input';
export type {
  InputLocale,
  PlayerInput,
  PlayerInputOptions
} from './input/player-input';
export {
  DEFAULT_WEAPON_ID,
  DEFAULT_WEAPON_SLOTS,
  isCycleWeaponKey,
  isFireKey,
  isJumpKey,
  isMoveKey,
  isReloadKey,
  isSprintKey,
  weaponSlotIndexFromKey
} from './input/input-model';
export type {
  FireCommand,
  FireSource,
  InputOptions,
  LookCommand,
  MoveCommand,
  MoveSource,
  ReloadCommand,
  SwitchWeaponCommand
} from './input/input-model';
export {
  createLocalSaveStore,
  DEFAULT_SAVE_STORAGE_KEY
} from './storage/local-save-store';
export type {
  LocalSaveStoreOptions,
  StorageAdapter
} from './storage/local-save-store';
