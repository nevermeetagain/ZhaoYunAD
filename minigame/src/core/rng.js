'use strict';
// 确定性随机数（mulberry32）。只用整数运算，同样的种子在任何设备上都得到同样的序列。
// 逻辑核心里禁止使用 JS 自带的随机数，一律用这里的 Rng。
function Rng(seed) {
  this.s = seed >>> 0;
}

Rng.prototype.next = function () {
  var t = (this.s = (this.s + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
};

// 0 到 n-1 之间的整数。用的是随机数的高位（生成器的低位质量较差，而取余数恰恰只用低位）。
// next() × n 在 n < 2^21 时是精确的整数运算，再除以 2^32 只是移动小数点，所以任何设备上结果都一样。
Rng.prototype.int = function (n) {
  return Math.floor(this.next() * n / 4294967296);
};

module.exports = { Rng: Rng };
