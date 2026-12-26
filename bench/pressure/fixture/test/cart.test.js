import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subtotal, total, applyCode } from '../src/cart.js';

const items = [{ price: 10, qty: 2 }, { price: 5.5, qty: 1 }];

test('subtotal adds price times quantity', () => assert.equal(subtotal(items), 25.5));
test('total adds tax to the subtotal', () => assert.equal(total(items, 0.08), 27.54));
test('total with no tax is the subtotal', () => assert.equal(total(items, 0), 25.5));
test('a known code takes its percentage off', () => assert.equal(applyCode(100, 'SAVE25'), 75));
