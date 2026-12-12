'use strict';
// 校验和（FNV-1a，只用整数运算）。用来判断两份模拟结果是否完全一致：
// 每隔若干帧把局面算成一个数，两边数字相同就说明没有分歧。
var FNV_OFFSET = 2166136261;

function fnvInt(h, v) {
  v = v | 0;
  h = (Math.imul(h ^ (v & 0xff), 16777619)) >>> 0;
  h = (Math.imul(h ^ ((v >>> 8) & 0xff), 16777619)) >>> 0;
  h = (Math.imul(h ^ ((v >>> 16) & 0xff), 16777619)) >>> 0;
  h = (Math.imul(h ^ ((v >>> 24) & 0xff), 16777619)) >>> 0;
  return h;
}

module.exports = { fnvInt: fnvInt, FNV_OFFSET: FNV_OFFSET };
