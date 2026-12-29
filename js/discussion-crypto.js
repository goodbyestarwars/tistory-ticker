/* 대화방(PC통신) 메시지 종단간 암호화.
 *
 * 저장 형식: 'enc:v1:' + base64url(IV 12바이트 ‖ AES-GCM 256 암호문). 공백·줄바꿈 없는 한 토큰이다.
 * 키: PBKDF2-SHA256(암호 + 고정 salt). CryptoKey는 추출할 수 없게 만들고 호출한 쪽이 메모리에만 둔다.
 *
 * 한계(반드시 알고 쓸 것)
 * - 접속 시각·사이트·글 길이, 글쓴이 이름, 종목방 태그([005930])는 숨기지 못한다. TLS를 풀어 보는
 *   프록시도 "암호화된 무언가를 주고받음"은 본다.
 * - 암호문은 공개 방명록에 그대로 보인다. 누구나 내려받아 암호를 대입해 볼 수 있으므로 암호는 길어야 한다.
 * - 암호를 잃어버리면 복구할 수 없다.
 * - 이 스크립트 자체를 바꿔치기하는 프록시는 막지 못한다(본문을 읽기만 하는 검사에 대한 보호다).
 */
(function (global) {
  'use strict';
  var PREFIX = 'enc:v1:';
  var IV_BYTES = 12, TAG_BYTES = 16;
  /* salt·반복 횟수를 바꾸면 기존 글을 풀 수 없다. 바꿀 때는 'enc:v2:'로 새 형식을 만든다. */
  var SALT = '9pay.discussion.e2ee.v1';
  var ITERATIONS = 600000;
  var encoder = new TextEncoder();

  function toBase64Url(bytes) {
    var binary = '';
    bytes.forEach(function (byte) { binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromBase64Url(text) {
    var binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, function (char) { return char.charCodeAt(0); });
  }
  /* 한글 암호는 기기마다 조합 방식이 달라 NFC로 맞춘다. */
  function deriveKey(passphrase) {
    return crypto.subtle.importKey('raw', encoder.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
      .then(function (material) {
        return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(SALT), iterations: ITERATIONS },
          material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      });
  }
  function encrypt(key, text) {
    var iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, encoder.encode(text)).then(function (buffer) {
      var packed = new Uint8Array(IV_BYTES + buffer.byteLength);
      packed.set(iv);
      packed.set(new Uint8Array(buffer), IV_BYTES);
      return PREFIX + toBase64Url(packed);
    });
  }
  /* 암호가 틀렸거나 글이 손상되면 거부(reject)한다. */
  function decrypt(key, token) {
    return Promise.resolve().then(function () {
      var packed = fromBase64Url(token.slice(PREFIX.length));
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: packed.slice(0, IV_BYTES) }, key, packed.slice(IV_BYTES));
    }).then(function (buffer) { return new TextDecoder().decode(buffer); });
  }
  /* 본문이 암호문이면 공백을 걷어 낸 토큰, 아니면 null(예전 평문 글). */
  function parse(text) {
    var token = String(text || '').trim();
    return token.indexOf(PREFIX) === 0 ? token.replace(/\s+/g, '') : null;
  }
  function encryptedLength(text) {
    return PREFIX.length + Math.ceil((IV_BYTES + TAG_BYTES + encoder.encode(text).length) * 4 / 3);
  }

  global.NineDiscussionCrypto = {
    available: !!(global.crypto && global.crypto.subtle),
    deriveKey: deriveKey, encrypt: encrypt, decrypt: decrypt, parse: parse, encryptedLength: encryptedLength
  };
}(window));
