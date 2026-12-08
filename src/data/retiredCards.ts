import type { Task } from '../types/index.ts';

// Only used to distinguish personal edits from bundled text when importing old saves.
const classicIds = new Set(['sweet', 'love', 'couple', 'intimate', 'advanced']);
const retiredFingerprints = new Set([
  // sweet
  '37fd28c94366d5a3', 'dd3fbfcba9e96e29', 'd8ecc1e9ddae0ecb', 'd73ec9ce78faaeb5', 'e9da946102aacef5',
  'bcf86108de615ee4', 'a1b73657ee61cc07', 'a4fc73cf13936199', 'b987b69874e53cec', '9657da1256b64fd4',
  'a4c1cc29753bbb7', 'e828f265e1cfc758', '6f8b0c1f5dbf8b28', 'da95c1762d4f0f47', '4f69c58bb76d577',
  '3fe74cbc80ade1a1', 'cd2526989de2c0ac', '8d286427b16cde4', '1becd09812d2b16c', '16c54333fb01ded6',
  'c9c3f56efb668de3', 'e2302332027d9802', 'd19862040e5c9e20', 'd40efb3eb99264ec', '36e58beb0f22ac57',
  '33946ab7670af16d', '778f9b6c07ab995e', '637b6cecb3a074f2', '7b76df19e62138ab', '47431d696d623277',
  '54940602cb69b1cd', 'b751ced16dd69f5f', '83647912bafbd1cc', 'bd1bd9848f54dc28', '1280bff059a4546d',
  '42aa8472e7b35e5c',
  // love
  'ae3166bd34f540c6', '9659d0d5a9ef2cec', 'd53329681325a70e', 'bc381900f5a29b30', '29409bdff0e96c',
  '8b55385e4855b47', '6a4195805232c92a', '4ec58d41c5cd5d40', '84e972b98d7adb23', 'abcd5ab835f53c73',
  'af78229200621827', '5595b7aa7bc4dac8', 'e9fea78eda7bb405', '799298faa3d566f9', '40eba0afbecb5af6',
  '1b0d25d73fa3eaa', '56be43ec44a5dcbf', '380899327e9d1d76', '36636d7c4284f056', '3aa6810298cc52d0',
  '8010080c593b72eb', '916d40aa597264a0', 'e816c0ad85905a67', 'fae189c8e8b53510', '59d33e785ae40c25',
  'c4e434f71931a4c', '5c5bbfb466bffc25', 'd75999d4b43a846f', '4145bbc179c6a040', '86f973b42c789106',
  'b1801d88336f8ef7', 'eb36119d9c9b3dab', '7889d458d5a6c0e8', '760a27e972c19fc1', 'bd122bd074a6840f',
  // couple
  '1fbcaae1a25ad239', '490d9f5185795ee3', 'df540c962986232b', 'f97338fbf2a4fee8', '9ba7ac7a08f468cb',
  '98b714dbe0241eaa', 'fe44650d1ee9b57c', '6b8cb4a32e8c4174', 'ebff44b4a2dd41ed', '605121460f7fcee6',
  '5181863d488ebf6a', 'b6725f1a15f5f76a', 'a1bc1c89bab8a392', '876422139543e86e', '429fbdc1e76cdf19',
  '89287a0acd2be1a3', 'f895865471714c0', 'da3f126f40515997', '2e17f0386c673763', '85094d5c12903498',
  '6f67de630a4ed570', '717b51e2bb9ba75f', '5e775874625aecad', 'f1371b008fb64a17', 'c8e3203c34c4d66',
  'e21209e836a03074', '3ee7d47cc7197667', '887fd3c559708c57', '4f79ab10fcee8bcd', '8f89e83e23d90a81',
  '717b33553e3e4d08', '3acfa6aff6d80946', '9a6aa74574dc36e0', '1505d877edab1159', 'dddfc616b9847c39',
  // intimate
  '723b7bf95bf55847', 'cf17b0838155596c', '3c09b348b9648e90', '8b6bd2bb5e0a4323', '350d05ba4f8889fa',
  '6ac96ff9d4531f42', '73a883f1f0babde2', 'b0c44310048d2fa9', '4bcdc535f995555c', '7930df41e841e2e9',
  'e6a9d6e108a707b3', '3f6cbe037c3081ea', '24d55ea646a572c1', 'c08a49dda554e90c', 'f7c9c59effd589a1',
  '29e8dd2ac18a5431', '7c5181b853179fa7', 'e9aaaf6408f09b9f', 'e0754d4e5f810eba', '100fdf97fba70f59',
  'a9c1867b967b2af3', 'b16be2a4955a377e', '2e82d70a9a6977f3', 'f17e6863a67aa017', '2ca06e0d5bf1e33f',
  '7cf9749b40e3c2e3', 'ef97275d31c20ff0', 'bc39451a607df345', 'd73ed654c133e254', '53d4435fb396d93d',
  'aba02b06ea674167', '1411da7eef604ee8', '7445fd6d6c8d500a', '1d52c5677e94543c', '97490f844c0c6784',
  // advanced
  '6779456bfc8fe4f5', '62a2470a285a0ced', 'e5b94016bcb3ca0a', 'd1528888322f4c71', '9bd3b0bb0b431baa',
  '5f3e9efb48b7b2cb', 'b60c70d2aa8a0447', 'dd5085ed9c7b3a0', 'ec056ea65fc104a5', 'd30ea4c848011106',
  '92d5ee35dc5a23ac', 'f32bf9f61a17841d', 'c3c14da7d4a92a67', 'b85d6fe964218a9f', '891b050433d23fa4',
  '6aa36ae20b00fc29', 'a3f4abc229278d53', '815b8205ce938a8a', 'bf3f10d74f29f559', 'ad9b33b8c7d6077b',
  '3929fd091cd59d69', 'db3c5ec4f9323b85', 'fd09b854fb0161de', '45b21de907cc783b', '3fb1f5dd3cbfea48',
  'a44437462daafff5', '40d615edd150723c', '260668d166a32680', '54305fdba02846fb', '96e0d90bf29f088d',
  '364e010f4312748d', 'c8d3430a5d43ab55', '847c2cd53e0c6f3', 'c613dc3b776b819b', '169bcc33d1639349',
  '491699fcab315e2f',
  // v4 preview
  'f2368d94e1932d5e', 'd08c601582a30d9f', 'e3a5260c5e7f1888', 'e6cb66f4b677c506', '808a4d5daa07ac9a',
  '73d886c9258e9e57', 'c37c6ec82ce4e6b', 'd0ada08310d1c9ad', '89d38f8efd63054c', 'f01dfc406e9e1953',
  '940065700be07ffb', 'aa7bb76d04565917', '6250e67b9064ca81', '3de109156b31d8c2', '80b0fd33b1c3a15',
  '80c0faf1b4903394', 'bc646c7d5a37890f', '4f61d9218f5ae2b3', '3e5a5e997371bcd', '69162e897c4b4c46',
  'a972e435f6b1a3dc', '9606913db5588323', '866162432b571059', '1de9e3f6ee41583c', 'aaa895c3ef1a89d2',
  'bc914d48f8ccd076', 'adff8a9a71afe8eb', '6592e525c2620353', 'c46bb154a9eca205', '9c1130cc3b161488',
  '4a5f4b8e3c6933b3', 'b5d3d51929dc9753', '5b40d7f08b892b40', '60945e03939f0f1d', '449ee3f0cf0eaf84',
  '627b374ffe3955af',
]);

// FNV-1a over UTF-16 code units. The key includes the original deck or preview group.
function fingerprint(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(text.charCodeAt(i))) * 0x100000001b3n);
  }
  return hash.toString(16);
}

function originalId(id: string) {
  return id.replace(/^classic-/, '');
}

export function isRetiredClassic(id: string): boolean {
  return classicIds.has(originalId(id));
}

export function wasBundledClassicCard(id: string, text: string): boolean {
  return retiredFingerprints.has(fingerprint(`${originalId(id)}/${text}`));
}

export function wasBundledPreviewCard(task: Task, sourceKind: string): boolean {
  return retiredFingerprints.has(fingerprint(`preview/${sourceKind}/${task.level}/${task.participants}/${task.text}`));
}
