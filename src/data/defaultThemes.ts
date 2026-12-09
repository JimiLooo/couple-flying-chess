import type {
  Task,
  TaskKind,
  TargetMode,
  Theme,
  ThemeLevel,
} from "../types/index.ts";
import { targetSize } from "../game/trio.ts";

type AuthoredCard = {
  text: string;
  main: NonNullable<Task["main"]>;
  target: TargetMode;
  kind?: TaskKind;
};
type AuthoredPack = Pick<Theme, "id" | "name" | "desc"> & {
  level: ThemeLevel;
  tasks: AuthoredCard[];
};

/**
 * 固定三人局（1男2女）完整任务卡
 *
 * 规则：
 * - 每张卡都有明确主角（main）
 * - L1～L4 任务可放弃并按等级喝酒，L5 任务不能放弃
 * - 选人方式：自己选 / 系统指定（随机） / 顺位上一位 / 顺位下一位
 * - 尽量控制在1～2人，支持女生与女生互动
 */

const RAW_TRIO_THEMES: AuthoredPack[] = [
  // ==================== Level 1：轻松热身 ====================
  {
    id: "trio-sweet",
    name: "轻松热身",
    desc: "低强度身体接触、建立熟悉感",
    level: 1,
    tasks: [
      // ---------- 男生被抽中 ----------
      {
        text: "{男生}必须抽打所有玩家的屁股各5下。",
        main: "male",
        target: "all",
      },
      {
        text: "{男生}坐俯卧撑10个。",
        main: "male",
        target: "self",
      },
      {
        text: "{男生}必须让{女生1}摸自己的腹肌10秒，并让{女生2}摸自己的胸部肌。",
        main: "male",
        target: "all",
      },
      {
        text: "{男生}必须隔着衣物同时摸{女生1}和{女生2}的胸部10秒。",
        main: "male",
        target: "all",
      },
      {
        text: "{男生}必须和系统指定的一个人石头剪刀布，输的人脱一件衣物。",
        main: "male",
        target: "random",
        kind: "penalty",
      },
      {
        text: "{男生}必须让顺位上一位玩家躺在自己腿上，直到下一回合",
        main: "male",
        target: "previous",
      },
      {
        text: "{男生}必须把手伸进顺位下一位玩家的衣服里暖手20秒。",
        main: "male",
        target: "next",
      },
      // ---------- 女生被抽中（以女生1为例，女生2被抽中时替换占位符即可） ----------
      {
        text: "{女生1}必须和{男生}石头剪刀布，输的人脱一件衣物。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须说出你最想看{男生}对{女生2}做什么，说完后问{男生}愿不愿意现在做。",
        main: "female1",
        target: "all",
      },
      {
        text: "{女生1}必须把头埋进{男生}的裤裆深呼吸10秒。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须和顺位下一位玩家十指紧扣，直到该玩家的回合",
        main: "female1",
        target: "next",
      },

      {
        text: "{女生1}必须和{女生2}互相摸对方的胸部各10秒。",
        main: "female1",
        target: "otherFemale",
      },
      {
        text: "{女生1}必须和{女生2}石头剪刀布，输的人脱一件衣物。",
        main: "female1",
        target: "otherFemale",
        kind: "penalty",
      },
    ],
  },

  // ==================== Level 2：感官升温 ====================
  {
    id: "trio-love",
    name: "感官升温",
    desc: "更多皮肤接触与轻度挑逗",
    level: 2,
    tasks: [
      // ---------- 男生被抽中 ----------
      {
        text: "{男生}必须轻轻咬住系统指定的一名女生的耳垂5秒。",
        main: "male",
        target: "random",
      },
      {
        text: "{男生}必须用舌尖舔过系统指定的一名女生的嘴唇一圈。",
        main: "male",
        target: "random",
      },

      {
        text: "{男生}必须抚摸自己选择的一名女生的胸部20秒。",
        main: "male",
        target: "choose",
      },
      {
        text: "{男生}必须公主抱起系统指定的一名女生，直到下一回合",
        main: "male",
        target: "random",
      },
      {
        text: "{男生}必须亲吻顺位上一位玩家的脚趾。",
        main: "male",
        target: "previous",
      },
      {
        text: "{男生}必须指出系统指定的一名女生身上自己最想摸的一个部位，并伸手摸10秒。",
        main: "male",
        target: "random",
      },
      // ---------- 女生被抽中 ----------
      {
        text: "{女生1}必须当着两人的面，用最直白的话说出自己现在最想被摸的地方。",
        main: "female1",
        target: "all",
      },
      {
        text: "{女生1}必须让{男生}摸自己的乳头10秒，期间不能躲开。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须亲吻系统指定的一个人的嘴唇10秒。",
        main: "female1",
        target: "random",
      },
      {
        text: "{女生1}必须主动轻轻咬住{男生}的耳垂5秒。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须用舌尖舔过{男生}的嘴唇一圈。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须把手伸进{男生}衣服里暖手10秒。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须隔着衣服抚摸{男生}的胸部或腹肌10秒。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须跪着地上让当椅子让男生坐着，直到下个回合。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须亲吻{男生}的脚趾。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须用舌头在{男生}耳边舔一圈。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须用自己的舌头舔{男生}的乳头10秒。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须和{女生2}互相用手指沿着对方内裤轻轻划过。",
        main: "female1",
        target: "otherFemale",
      },
      {
        text: "{女生1}必须让系统指定的一个人把手伸进自己衣服里暖手10秒。",
        main: "female1",
        target: "random",
      },
      {
        text: "{女生1}必须亲吻{女生2}一下。",
        main: "female1",
        target: "otherFemale",
      },
    ],
  },

  // ==================== Level 3：衣物褪去 ====================
  {
    id: "trio-couple",
    name: "衣物褪去",
    desc: "脱衣与更直接的肌肤接触",
    level: 3,
    tasks: [
      // ---------- 男生被抽中 ----------
      {
        text: "{男生}必须脱掉所有的女生的一件上衣。",
        main: "male",
        target: "all",
      },
      {
        text: "{男生}必须脱掉系统指定的一名女生的裤子或裙子。",
        main: "male",
        target: "random",
      },
      {
        text: "{男生}必须把顺位下一位玩家的内裤拉低一点点再松开。",
        main: "male",
        target: "next",
      },
      {
        text: "{男生}必须亲吻系统指定的一名女生的脸一下。",
        main: "male",
        target: "random",
      },
      {
        text: "{男生}必须隔着内裤抚摸系统指定的一名女生的私密部位20秒。",
        main: "male",
        target: "random",
      },
      {
        text: "{男生}必须把脸埋进顺位上一位玩家的胸口磨蹭15秒。",
        main: "male",
        target: "previous",
      },
      {
        text: "{男生}必须脱掉系统指定的一名女生一只袜子并亲吻脚背。",
        main: "male",
        target: "random",
      },
      {
        text: "{男生}必须在系统指定的一名女生大腿内侧亲吻，距离核心部位约1厘米但不触碰。",
        main: "male",
        target: "random",
      },
      {
        text: "{男生}必须轻咬系统指定的一名女生的屁股。",
        main: "male",
        target: "random",
      },
      {
        text: "{男生}必须用舌头从系统指定的一名女生的耳朵附近舔一圈。",
        main: "male",
        target: "random",
      },

      // ---------- 女生被抽中 ----------
      {
        text: "{女生1}必须自己脱掉上衣一件。",
        main: "female1",
        target: "self",
      },
      {
        text: "{女生1}必须自己脱掉裤子或裙子一件。",
        main: "female1",
        target: "self",
      },
      {
        text: "{女生1}必须主动用嘴把{男生}的内裤拉低一点点再松开。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须隔着内裤抚摸{男生}的私密部位20秒。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须把脸埋进{男生}的胸口或脖子磨蹭15秒。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须脱掉{男生}的一只袜子并亲吻脚背。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须在{男生}大腿内侧亲吻，距离核心部位约1厘米但不触碰。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须和{女生2}互相脱掉对方的上衣。",
        main: "female1",
        target: "otherFemale",
      },
      {
        text: "{女生1}必须让系统指定的一个人脱掉自己的上衣，期间不能反抗。",
        main: "female1",
        target: "random",
      },
      {
        text: "{女生1}必须脱掉{女生2}的一只袜子并亲吻脚背。",
        main: "female1",
        target: "otherFemale",
      },
    ],
  },

  // ==================== Level 4：深度挑逗 ====================
  {
    id: "trio-intimate",
    name: "深度挑逗",
    desc: "边缘性行为与强烈刺激",
    level: 4,
    tasks: [
      // ---------- 男生被抽中 ----------
      {
        text: "{男生}脱光全部衣物",
        main: "male",
        target: "self",
      },
      {
        text: "{男生}必须为自己选择的一名女生口交30秒。",
        main: "male",
        target: "choose",
      },
      {
        text: "{男生}必须用手指在系统指定的一名女生入口打转30秒，不进入。",
        main: "male",
        target: "random",
      },
      {
        text: "{男生}必须用嘴吮吸顺位下一位玩家乳头30秒。同时抚摸另一位玩家的乳头",
        main: "male",
        target: "next",
      },
      {
        text: "{男生}必须拍打上一位玩家的阴部，直到对方有感觉。",
        main: "male",
        target: "previous",
      },
      {
        text: "{男生}必须用舌尖快速刺激上一位玩家的敏感点20秒。",
        main: "male",
        target: "previous",
      },
      {
        text: "{男生}必须让系统指定的一名女生坐在自己脸上30秒。",
        main: "male",
        target: "random",
      },
      {
        text: "{男生}必须含住系统指定的一名女生的乳头轻轻拉扯10秒。",
        main: "male",
        target: "random",
      },
      {
        text: "{女生1}必须用手掌包裹在{男生}龟头顶端打转30秒。同时{女生2}刺激男生的乳头",
        main: "male",
        target: "all",
      },
      {
        text: "{女生1}和{女生2}各含住{男生}的乳头轻轻拉扯10秒。",
        main: "male",
        target: "all",
      },

      // ---------- 女生被抽中 ----------
      {
        text: "{女生1}必须脱光衣服让{女生2}和{男生}各扇奶子一下",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须为{男生}口交30秒。同时{女生2}和男生kiss",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须用手帮{男生}自慰，直到流出淫液，让{女生2}舔干净",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}和{女生2}大腿交叉互相蹭下体10秒。",
        main: "female1",
        target: "otherFemale",
      },
      {
        text: "{女生1}做出M腿的姿势让大家欣赏10秒。",
        main: "female1",
        target: "self",
      },
      {
        text: "{女生1}必须用舌尖快速刺激{女生2}的敏感点20秒。",
        main: "female1",
        target: "otherFemale",
      },
      {
        text: "{女生1}必须坐在{男生}脸上30秒。",
        main: "female1",
        target: "male",
      },
      {
        text: "{女生1}必须坐在{女生2}脸上30秒。",
        main: "female1",
        target: "otherFemale",
      },
      {
        text: "{女生1}必须和{女生2}互相用手刺激对方，看谁先出声。",
        main: "female1",
        target: "otherFemale",
      },
      {
        text: "{女生1}必须自己脱光，让另外两个人一起欣赏10秒。",
        main: "female1",
        target: "all",
      },
      {
        text: "{女生1}必须为自己选择的一个人（男生或另一名女生）进行口交20秒。",
        main: "female1",
        target: "choose",
      },
    ],
  },

  // ==================== Level 5：直接实战 ====================
  {
    id: "trio-advanced",
    name: "直接实战",
    desc: "插入与高强度身体互动",
    level: 5,
    tasks: [
      // ---------- 男生被抽中 ----------
      {
        text: "恭喜{男生}获得本次游戏的冠军，接下来所有人脱光衣服撅起屁股合影留恋。",
        main: "male",
        target: "all",
      },
      // ---------- 女生被抽中 ----------
      {
        text: "恭喜{女生1}获得本次游戏的冠军，接下来所有人脱光衣服撅起屁股合影留恋。",
        main: "female1",
        target: "all",
      },
    ],
  },
];

export const DEFAULT_THEMES: Theme[] = RAW_TRIO_THEMES.map(
  ({ tasks, ...theme }) => ({
    ...theme,
    audience: "common",
    tasks: tasks.map((card) => ({
      ...card,
      level: theme.level,
      kind: card.kind ?? "interaction",
      participants: targetSize(card.target),
    })),
  }),
);

const spiralTheme: Theme = {
  id: "spiral-mix",
  name: "三圈进阶",
  desc: "按棋盘等级抽取五个三人题包的原题。",
  audience: "common",
  tasks: DEFAULT_THEMES.flatMap((theme) => theme.tasks),
};
export const PLAYABLE_THEMES = [spiralTheme, ...DEFAULT_THEMES];
