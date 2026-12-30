import { Injectable } from '@angular/core';
import * as blake from 'blakejs';
import {BigNumber} from 'bignumber.js';
import { tools as nanoTools } from 'nanocurrency-web';
import { isFixedHex, validateNanoWork } from './nano-work';
import { pbkdf2Sync } from 'pbkdf2';

// The Nano signing implementation is provided by the existing browser script.
// Describe its public API without changing the cryptographic implementation.
const nacl = (window as unknown as {
  nacl: {
    sign: { keyPair: { fromSecretKey: (key: Uint8Array, expanded?: boolean) => {
      publicKey: Uint8Array; secretKey: Uint8Array;
    } } };
    randomBytes: (length: number) => Uint8Array;
  };
}).nacl;
const STATE_BLOCK_PREAMBLE = '0000000000000000000000000000000000000000000000000000000000000006';

export interface StateBlock {
  account: string;
  previous: string;
  representative: string;
  balance: string;
  link: string;
  signature: string;
  work: string;
}

export enum TxType {'send', 'receive', 'open', 'change'}

// Accepted by bignumber.js constructors without a namespace-only type import.
type NumericValue = string | number | BigNumber;

@Injectable()
export class UtilService {

  constructor() {
  }

  hex = {
    toUint4: hexToUint4,
    fromUint8: uint8ToHex,
    toUint8: hexToUint8,
    isHex: isHex,
  };
  uint4 = {
    toUint5: uint4ToUint5,
    toUint8: uint4ToUint8,
  };
  uint5 = {
    toString: uint5ToString,
  };
  uint8 = {
    toUint4: uint8ToUint4,
    fromHex: hexToUint8,
    toHex: uint8ToHex,
  };
  dec = {
    toHex: decToHex,
  };
  big = {
    add: bigAdd,
  };
  string = {
    isNumeric: isNumeric,
    mnemonicToSeedSync: mnemonicToSeedSync,
  };
  account = {
    generateAccountSecretKeyBytes: generateAccountSecretKeyBytes,
    deriveSecretKey: deriveSecretKey,
    derivePublicKey: derivePublicKey,
    deriveAddress: deriveAddress,
    generateAccountKeyPair: generateAccountKeyPair,
    getPublicAccountID: getPublicAccountID,
    generateSeedBytes: generateSeedBytes,
    getAccountPublicKey: getAccountPublicKey,
    getAccountChecksum: getAccountChecksum,
    setPrefix: setPrefix,
    isValidAccount: isValidAccount,
    isValidNanoAmount: isValidNanoAmount,
    isValidAmount: isValidAmount,
  };
  nano = {
    mnanoToRaw: mnanoToRaw,
    knanoToRaw: knanoToRaw,
    nanoToRaw: nanoToRaw,
    rawToMnano: rawToMnano,
    rawToKnano: rawToKnano,
    rawToNano: rawToNano,
    hashStateBlock: hashStateBlock,
    hashStateBlockHex: hashStateBlockHex,
    prepareSweepBlock: prepareSweepBlock,
    isValidSeed: isValidSeed,
    isValidHash: isValidHash,
    isValidIndex: isValidIndex,
    isValidSignature: isValidSignature,
    isValidWork: isValidWork,
    validateWork: validateWork,
    difficultyFromMultiplier: difficultyFromMultiplier,
    multiplierFromDifficulty: multiplierFromDifficulty,
  };
  array = {
    shuffle: shuffle,
    findWithAttr: findWithAttr,
    equalArrays: equalArrays
  };

}



/** Hex Functions **/
function hexToUint4(hexValue: string): Uint8Array {
  const uint4 = new Uint8Array(hexValue.length);
  for (let i = 0; i < hexValue.length; i++) uint4[i] = parseInt(hexValue.substr(i, 1), 16);

  return uint4;
}
function hexToUint8(hexValue: string): Uint8Array {
  // eslint-disable-next-line no-bitwise
  const length = (hexValue.length / 2) | 0;
  const uint8 = new Uint8Array(length);
  for (let i = 0; i < length; i++) uint8[i] = parseInt(hexValue.substr(i * 2, 2), 16);

  return uint8;
}

// Check if string is hexdecimal
function isHex(h: string): boolean {
  const re = /^[0-9a-fA-F]+$/;
  return re.test(h);
}


/** Uint4 Functions **/
function uint4ToUint8(uintValue: ArrayLike<number>): Uint8Array {
  const length = uintValue.length / 2;
  const uint8 = new Uint8Array(length);
  for (let i = 0; i < length; i++)	uint8[i] = uintValue[i * 2] * 16 + uintValue[i * 2 + 1];

  return uint8;
}

/* eslint-disable no-bitwise */
function uint4ToUint5(uintValue: ArrayLike<number>): Uint8Array {
  const length = uintValue.length / 5 * 4;
  const uint5 = new Uint8Array(length);
  for (let i = 1; i <= length; i++) {
    const n = i - 1;
    const m = i % 4;
    const z = n + ((i - m) / 4);
    const right = uintValue[z] << m;
    let left;
    if (((length - i) % 4) === 0)	left = uintValue[z - 1] << 4;
    else	left = uintValue[z + 1] >> (4 - m);
    uint5[n] = (left + right) % 32;
  }
  return uint5;
}
/* eslint-enable no-bitwise */

function uint4ToHex(uint4: ArrayLike<number>): string {
  let hex = '';
  for (let i = 0; i < uint4.length; i++) hex += uint4[i].toString(16).toUpperCase();
  return hex;
}


/** Uint5 Functions **/
function uint5ToString(uint5: ArrayLike<number>): string {
  const letter_list = '13456789abcdefghijkmnopqrstuwxyz'.split('');
  let string = '';
  for (let i = 0; i < uint5.length; i++)	string += letter_list[uint5[i]];

  return string;
}

/* eslint-disable no-bitwise */
function uint5ToUint4(uint5: ArrayLike<number>): Uint8Array {
  const length = uint5.length / 4 * 5;
  const uint4 = new Uint8Array(length);
  for (let i = 1; i <= length; i++) {
    const n = i - 1;
    const m = i % 5;
    const z = n - ((i - m) / 5);
    const right = uint5[z - 1] << (5 - m);
    const left = uint5[z] >> m;
    uint4[n] = (left + right) % 16;
  }
  return uint4;
}
/* eslint-enable no-bitwise */


/** Uint8 Functions **/
function uint8ToHex(uintValue: ArrayLike<number>): string {
  let hex = '';
  let aux;
  for (let i = 0; i < uintValue.length; i++) {
    aux = uintValue[i].toString(16).toUpperCase();
    if (aux.length === 1) {
      aux = '0' + aux;
    }
    hex += aux;
    aux = '';
  }

  return(hex);
}

/* eslint-disable no-bitwise */
function uint8ToUint4(uintValue: ArrayLike<number>): Uint8Array {
  const uint4 = new Uint8Array(uintValue.length * 2);
  for (let i = 0; i < uintValue.length; i++) {
    uint4[i * 2] = uintValue[i] / 16 | 0;
    uint4[i * 2 + 1] = uintValue[i] % 16;
  }

  return uint4;
}
/* eslint-enable no-bitwise */


/** Dec Functions **/
function decToHex(decValue: string | number | BigNumber, bytes: number | null = null): string {
  // eslint-disable-next-line prefer-const
  const dec = decValue.toString().split('');
  const sum: number[] = [];
  let hex = '';
  const hexArray: string[] = [];
  let i: number;
  let s: number;
  while (dec.length) {
    s = Number(dec.shift() ?? '0');
    for (i = 0; s || i < sum.length; i++) {
      s += (sum[i] || 0) * 10;
      sum[i] = s % 16;
      s = (s - sum[i]) / 16;
    }
  }
  while (sum.length) {
    const value = sum.pop();
    if (value !== undefined) hexArray.push(value.toString(16));
  }

  hex = hexArray.join('');

  if (hex.length % 2 !== 0) {
    hex = '0' + hex;
  }

  if (bytes !== null && bytes > hex.length / 2) {
    const diff = bytes - hex.length / 2;
    for (let j = 0; j < diff; j++) {
      hex = '00' + hex;
    }
  }

  return hex;
}

// BigNumber functions
function bigAdd(input: NumericValue, value: NumericValue): string {
  const insert = new BigNumber(input);
  const val = new BigNumber(value);
  return insert.plus(val).toString(10);
}

/** String Functions **/
function stringToUint5(string: string): Uint8Array {
  const letter_list = '13456789abcdefghijkmnopqrstuwxyz'.split('');
  const length = string.length;
  const string_array = string.split('');
  const uint5 = new Uint8Array(length);
  for (let i = 0; i < length; i++)	uint5[i] = letter_list.indexOf(string_array[i]);
  return uint5;
}

function isNumeric(val: string | number): boolean {
  // numerics and last character is not a dot and number of dots is 0 or 1
  const isnum = /^-?\d*\.?\d*$/.test(String(val)) && val !== '';
  return isnum && String(val).slice(-1) !== '.';
}

function mnemonicToSeedSync(mnemonic: string, password: string | null = null) {
  // const mnemonicBuffer = Buffer.from((mnemonic || '').normalize('NFKD'), 'utf8');
  // const saltBuffer = Buffer.from(this.salt((password || '').normalize('NFKD')), 'utf8');
  // Using textencoder here instead ensures it returns an Uint8Array when using the desktop app
  // and not a Buffer object that messes up the bip39 seed
  const enc = new TextEncoder();
  const mnemonicBuffer = enc.encode(mnemonic);
  const saltBuffer = enc.encode('mnemonic' + (password || ''));
  return pbkdf2Sync(mnemonicBuffer, saltBuffer, 2048, 64, 'sha512');
}


/** Account Functions **/
function generateAccountSecretKeyBytes(seedBytes: Uint8Array, accountIndex: number): Uint8Array {
  const accountBytes = hexToUint8(decToHex(accountIndex, 4));
  const context = blake.blake2bInit(32);
  blake.blake2bUpdate(context, seedBytes);
  blake.blake2bUpdate(context, accountBytes);
  const newKey = blake.blake2bFinal(context);

  return newKey;
}

function deriveSecretKey(seed: string, index: number): string {
  if (!isValidSeed(seed) || !isValidIndex(index)) throw new Error('Invalid seed or account index');
  return uint8ToHex(generateAccountSecretKeyBytes(hexToUint8(seed), index));
}

function derivePublicKey(privateKey: string): string {
  if (!isValidSeed(privateKey)) throw new Error('Invalid private key');
  return uint8ToHex(generateAccountKeyPair(hexToUint8(privateKey)).publicKey);
}

function deriveAddress(publicKey: string): string {
  if (!isValidHash(publicKey)) throw new Error('Invalid public key');
  return getPublicAccountID(hexToUint8(publicKey));
}

function getAccountChecksum(pubkey: Uint8Array): Uint8Array {
  const context = blake.blake2bInit(5);
  blake.blake2bUpdate(context, pubkey);
  const out = blake.blake2bFinal(context);
  return out.reverse();
}

function generateAccountKeyPair(accountSecretKeyBytes: Uint8Array, expanded = false) {
  return nacl.sign.keyPair.fromSecretKey(accountSecretKeyBytes, expanded);
}

function getPublicAccountID(accountPublicKeyBytes: Uint8Array, prefix = 'nano'): string {
  const accountHex = util.uint8.toHex(accountPublicKeyBytes);
  const keyBytes = util.uint4.toUint8(util.hex.toUint4(accountHex)); // For some reason here we go from u, to hex, to 4, to 8??
  const checksum = util.uint5.toString(util.uint4.toUint5(util.uint8.toUint4(blake.blake2b(keyBytes, undefined, 5).reverse())));
  const account = util.uint5.toString(util.uint4.toUint5(util.hex.toUint4(`0${accountHex}`)));

  return `${prefix}_${account}${checksum}`;
}

function isValidAccount(account: string): boolean {
  return typeof account === 'string' && (account.length === 64 || account.length === 65) && nanoTools.validateAddress(account);
}

// Check if a string is a numeric and larger than 0 but less than nano supply
function isValidNanoAmount(val: string) {
  // numerics and last character is not a dot and number of dots is 0 or 1
  const isnum = /^-?\d*\.?\d*$/.test(val);
  if (isnum && String(val).slice(-1) !== '.') {
    if (val !== '' && mnanoToRaw(val).gte(1) && isValidAmount(mnanoToRaw(val).toFixed())) {
      return true;
    } else {
      return false;
    }
  } else {
    return false;
  }
}

// Check if valid raw amount
function isValidAmount(val: string) {
  return typeof val === 'string' && val.length <= 39 && /^(0|[1-9][0-9]*)$/.test(val) && !/[^0-9]/.test(val) && BigInt(val) <= (1n << 128n) - 1n;
}

function getAccountPublicKey(account: string): string {
  if (!isValidAccount(account)) {
    throw new Error(`Invalid nano account`);
  }
  const account_crop = account.length === 64 ? account.substring(4, 64) : account.substring(5, 65);
  const isValid = /^[13456789abcdefghijkmnopqrstuwxyz]+$/.test(account_crop);
  if (!isValid) throw new Error(`Invalid nano account`);

  const key_uint4 = array_crop(uint5ToUint4(stringToUint5(account_crop.substring(0, 52))));
  const hash_uint4 = uint5ToUint4(stringToUint5(account_crop.substring(52, 60)));
  const key_array = uint4ToUint8(key_uint4);
  const blake_hash = blake.blake2b(key_array, undefined, 5).reverse();

  if (!equalArrays(hash_uint4, uint8ToUint4(blake_hash))) throw new Error(`Incorrect checksum`);

  return uint4ToHex(key_uint4);
}

function setPrefix(account: string, prefix = 'xrb'): string {
  if (prefix === 'nano') {
    return account.replace('xrb_', 'nano_');
  } else {
    return account.replace('nano_', 'xrb_');
  }
}

/**
 * Conversion functions
 */
const mnano = 1000000000000000000000000000000;
const knano = 1000000000000000000000000000;
const nano  = 1000000000000000000000000;
function mnanoToRaw(value: NumericValue): BigNumber {
  return new BigNumber(value).times(mnano);
}
function knanoToRaw(value: NumericValue): BigNumber {
  return new BigNumber(value).times(knano);
}
function nanoToRaw(value: NumericValue): BigNumber {
  return new BigNumber(value).times(nano);
}
function rawToMnano(value: NumericValue): BigNumber {
  return new BigNumber(value).div(mnano);
}
function rawToKnano(value: NumericValue): BigNumber {
  return new BigNumber(value).div(knano);
}
function rawToNano(value: NumericValue): BigNumber {
  return new BigNumber(value).div(nano);
}

/**
 * Nano functions
 */
function isValidSeed(val: string) {
  return isFixedHex(val, 64);
}

function isValidHash(val: string) {
  return isFixedHex(val, 64);
}

function isValidIndex(val: number) {
  return Number.isInteger(val) && val >= 0 && val <= 0xffffffff;
}

function isValidSignature(val: string) {
  return isFixedHex(val, 128);
}

function isValidWork(val: string) {
  return isFixedHex(val, 16);
}

function validateWork(blockHash: string, threshold: string, work: string) {
  return validateNanoWork(blockHash, threshold, work);
}

// Only these five fields participate in the Nano state-block hash.
// Signature, work and subtype metadata never enter this digest.
function hashStateBlock(block: Pick<StateBlock, 'account' | 'previous' | 'representative' | 'balance' | 'link'>) {
  const balance = new BigNumber(block.balance);
  if (balance.isNegative() || balance.isNaN()) {
    throw new Error(`Negative or NaN balance`);
  }
  let balancePadded = balance.toString(16);
  while (balancePadded.length < 32) balancePadded = '0' + balancePadded; // Left pad with 0's
  const context = blake.blake2bInit(32);
  blake.blake2bUpdate(context, hexToUint8(STATE_BLOCK_PREAMBLE));
  blake.blake2bUpdate(context, hexToUint8(getAccountPublicKey(block.account)));
  blake.blake2bUpdate(context, hexToUint8(block.previous));
  blake.blake2bUpdate(context, hexToUint8(getAccountPublicKey(block.representative)));
  blake.blake2bUpdate(context, hexToUint8(balancePadded));
  blake.blake2bUpdate(context, hexToUint8(block.link));
  return blake.blake2bFinal(context);
}

// Validate untrusted fields before serializing a state block for offline signing.
function hashStateBlockHex(block: Pick<StateBlock, 'account' | 'previous' | 'representative' | 'balance' | 'link'>): string {
  if (!isValidAccount(block.account) || !isValidAccount(block.representative) ||
      !isValidHash(block.previous) || !isValidHash(block.link) || !isValidAmount(block.balance)) {
    throw new Error('Invalid state block');
  }
  return uint8ToHex(hashStateBlock(block));
}

// Construct a checked state block for the existing NanoBlockService signing path.
function prepareSweepBlock(privateKey: string, balance: string, previous: string | null, representative: string, link: string, work: string) {
  if (!isValidSeed(privateKey) || !isValidWork(work)) throw new Error('Invalid sweep key or work');
  const keyPair = {...generateAccountKeyPair(hexToUint8(privateKey)), expanded: false};
  const block: StateBlock & {type: 'state'; link_as_account: string} = {
    type: 'state',
    account: deriveAddress(uint8ToHex(keyPair.publicKey)),
    previous: previous ?? '0'.repeat(64),
    representative,
    balance,
    link,
    link_as_account: deriveAddress(link),
    signature: '',
    work,
  };
  return {hash: hashStateBlockHex(block), block, keyPair};
}

// Determine new difficulty from base difficulty (hexadecimal string) and a multiplier (float). Returns hex string
export function difficultyFromMultiplier(multiplier: number, base_difficulty: string): string {
  const big64 = new BigNumber(2).pow(64);
  const big_multiplier = new BigNumber(multiplier);
  const big_base = new BigNumber(base_difficulty, 16);
  return big64.minus((big64.minus(big_base).dividedToIntegerBy(big_multiplier))).toString(16);
}

// Determine new multiplier from base difficulty (hexadecimal string) and target difficulty (hexadecimal string). Returns Number
export function multiplierFromDifficulty(difficulty: string, base_difficulty: string): number {
  const big64 = new BigNumber(2).pow(64);
  const big_diff = new BigNumber(difficulty, 16);
  const big_base = new BigNumber(base_difficulty, 16);
  return big64.minus(big_base).dividedBy(big64.minus(big_diff)).toNumber();
}

// shuffle any array
function shuffle<T>(array: T[]): T[] {
  let currentIndex = array.length, temporaryValue, randomIndex;

  // While there remain elements to shuffle...
  while (0 !== currentIndex) {

    // Pick a remaining element...
    randomIndex = Math.floor(Math.random() * currentIndex);
    currentIndex -= 1;

    // And swap it with the current element.
    temporaryValue = array[currentIndex];
    array[currentIndex] = array[randomIndex];
    array[randomIndex] = temporaryValue;
  }

  return array;
}

function array_crop (array: Uint8Array): Uint8Array {
  const length = array.length - 1;
  const cropped_array = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    cropped_array[i] = array[i + 1];
  }
  return cropped_array;
}

function equalArrays (array1: ArrayLike<number>, array2: ArrayLike<number>): boolean {
  if (array1.length !== array2.length) {
    return false;
  }
  for (let i = 0; i < array1.length; i++) {
    if (array1[i] !== array2[i])	return false;
  }
  return true;
}

// find the position in an array given an attribute and value
function findWithAttr<T extends object>(array: T[], attr: keyof T, value: unknown): number {
  for (let i = 0; i < array.length; i += 1) {
      if (array[i][attr] === value) {
          return i;
      }
  }
  return -1;
}

function generateSeedBytes(): Uint8Array {
  return nacl.randomBytes(32);
}

const util = {
  hex: {
    toUint4: hexToUint4,
    fromUint8: uint8ToHex,
    toUint8: hexToUint8,
    isHex: isHex,
  },
  uint4: {
    toUint5: uint4ToUint5,
    toUint8: uint4ToUint8,
  },
  uint5: {
    toString: uint5ToString,
  },
  uint8: {
    toUint4: uint8ToUint4,
    fromHex: hexToUint8,
    toHex: uint8ToHex,
  },
  dec: {
    toHex: decToHex,
  },
  big: {
    add: bigAdd,
  },
  string: {
    isNumeric: isNumeric,
    mnemonicToSeedSync: mnemonicToSeedSync,
  },
  account: {
    generateAccountSecretKeyBytes: generateAccountSecretKeyBytes,
    deriveSecretKey: deriveSecretKey,
    derivePublicKey: derivePublicKey,
    deriveAddress: deriveAddress,
    generateAccountKeyPair: generateAccountKeyPair,
    getPublicAccountID: getPublicAccountID,
    generateSeedBytes: generateSeedBytes,
    getAccountPublicKey: getAccountPublicKey,
    getAccountChecksum: getAccountChecksum,
    setPrefix: setPrefix,
    isValidAccount: isValidAccount,
    isValidNanoAmount: isValidNanoAmount,
    isValidAmount: isValidAmount,
  },
  nano: {
    mnanoToRaw: mnanoToRaw,
    knanoToRaw: knanoToRaw,
    nanoToRaw: nanoToRaw,
    rawToMnano: rawToMnano,
    rawToKnano: rawToKnano,
    rawToNano: rawToNano,
    hashStateBlock: hashStateBlock,
    hashStateBlockHex: hashStateBlockHex,
    prepareSweepBlock: prepareSweepBlock,
    isValidSeed: isValidSeed,
    isValidHash: isValidHash,
    isValidIndex: isValidIndex,
    isValidSignature: isValidSignature,
    isValidWork: isValidWork,
    validateWork: validateWork,
    difficultyFromMultiplier: difficultyFromMultiplier,
    multiplierFromDifficulty: multiplierFromDifficulty,
  },
  array: {
    shuffle: shuffle,
    findWithAttr: findWithAttr,
    equalArrays: equalArrays
  }
};
