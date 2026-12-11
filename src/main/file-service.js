import { Buffer } from 'node:buffer';
import {
  access,
  mkdir,
  open as openFile,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile
} from 'node:fs/promises';
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  normalize,
  relative,
  resolve
} from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FILE_TOO_LARGE_MARKER, STALE_FILE_MARKER } from '../shared/errors.js';

export const RECENT_FILE_LIMIT = 12;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
export const MARKDOWN_EXTENSIONS = ['.md', '.markdown', '.txt'];
export const IMAGE_EXTENSIONS = [
  '.avif',
  '.bmp',
  '.gif',
  '.jpeg',
  '.jpg',
  '.png',
  '.svg',
  '.webp'
];
export const MARKDOWN_FILTERS = [
  { name: 'Markdown', extensions: ['md', 'markdown'] },
  { name: 'Text', extensions: ['txt'] }
];

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

function bringWindowForward(window) {
  if (!window || window.isDestroyed?.()) return;
  if (window.isMinimized?.()) window.restore?.();
  window.show?.();
  window.focus?.();
}

function imageStamp(milliseconds) {
  const date = new Date(milliseconds);
  const pad = (value) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
    '-',
    String(date.getMilliseconds()).padStart(3, '0')
  ].join('');
}

function assertDocumentSize(size) {
  if (Number(size) > MAX_DOCUMENT_BYTES) {
    const megabytes = (Number(size) / (1024 * 1024)).toFixed(1);
    throw new Error(
      `${FILE_TOO_LARGE_MARKER}: 文件约 ${megabytes} MB，超过 10 MB 的打开上限。`
    );
  }
}

function assertAbsolutePath(filePath) {
  if (typeof filePath !== 'string' || !isAbsolute(filePath)) {
    throw new TypeError('A valid absolute file path is required.');
  }
}

function hasAllowedExtension(filePath, extensions) {
  return extensions.includes(extname(filePath).toLowerCase());
}

export function isDocumentPath(filePath) {
  return (
    typeof filePath === 'string' &&
    isAbsolute(filePath) &&
    hasAllowedExtension(filePath, MARKDOWN_EXTENSIONS)
  );
}

export function isImagePath(filePath) {
  return (
    typeof filePath === 'string' &&
    isAbsolute(filePath) &&
    hasAllowedExtension(filePath, IMAGE_EXTENSIONS)
  );
}

function assertDocumentPath(filePath) {
  assertAbsolutePath(filePath);
  if (!hasAllowedExtension(filePath, MARKDOWN_EXTENSIONS)) {
    throw new Error('Only Markdown and plain-text documents can be accessed.');
  }
}

function assertImagePath(filePath) {
  assertAbsolutePath(filePath);
  if (!hasAllowedExtension(filePath, IMAGE_EXTENSIONS)) {
    throw new Error('Only supported local image files can be resolved.');
  }
}

const IMAGE_MIME_TYPES = Object.freeze({
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
});

function imageMimeForPath(filePath) {
  return IMAGE_MIME_TYPES[extname(filePath).toLowerCase()] || '';
}

function assertSafeChildName(name) {
  const trimmed = String(name ?? '').trim();
  if (
    !trimmed ||
    trimmed === '.' ||
    trimmed === '..' ||
    /[\\/]/u.test(trimmed) ||
    /[<>:"|?*\x00-\x1f]/u.test(trimmed)
  ) {
    throw new Error('文件名包含无效字符或为空。');
  }
  return trimmed;
}
function recentKey(filePath) {
  const normalized = normalize(filePath);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

export function decodeMarkdown(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buffer.includes(0)) {
    throw new Error('This file appears to be binary (contains NUL bytes).');
  }

  const bom = buffer.subarray(0, 3).equals(UTF8_BOM);
  const content = bom ? buffer.subarray(3) : buffer;

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(content);
    return { text, encoding: 'utf8', bom };
  } catch {
    throw new Error('This file is not valid UTF-8 text.');
  }
}

const common = "的一是不了在人有我他这个们中来上大为和国地到以说时要就出会可也你对生能而子那得于着下自之年过发后作里用道行所然家种事成方多经么去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实日军者意无力它与长把机十民第公此已工使情明性知全三又关点正业外将两高间由问很最重并物手应战向头文体政美相见被利什二等产或新己制身果加西斯月话合回特代内信表化老给世位次度门任常先海通教儿原东声提立及比员解水名真论处走义各入几口认条平系气题活尔更别打女变四神总何电数安少报才结反受目太量再感建务做接必场件计管期市直德资命山金指克许统区保至队形社便空决治展马科司五基眼书非则听白却界达光放强即像难且权思王象完设式色路记南品住告类求据程北边死张该交规万取拉格望觉术领共确传师观清今切院让识候带导争运笑飞风步改收根干造言联持组每济车亲极林服快办议往元英士证近失转夫令准布始怎呢存未远叫台单影具罗字爱击流备兵连调深商算质团集百需价花党华城石级整府离况亚请技际约示复病息究线似官火断精满支视消越器容照须九增研写称企八功吗包片史委乎查轻易早曾除农找装广显李标谈吃图念六引历首医局突专费号尽另周较注语仅考落青随选列武红响虽推势参希古众构房半节土投某案黑维革划敌致陈律足态护七兴派孩验责营星够章音跟志底站严巴例防族供效续施留讲型料终答紧黄绝奇察母京段依批群项故按河米围江织害斗双境客纪采举杀攻父苏密低朝友诉止细愿千值仍男钱破网热助倒育属坐帝限船脸职速刻乐否刚威毛状率甚独球般普怕弹校苦创假久错承印晚兰试股拿脑预谁益阳若哪微尼继送急血惊伤素药适波夜省初喜卫源食险待述陆习置居劳财环排福纳欢雷警获模充负云停木游龙树疑层冷洲冲射略范竟句室异激汉村哈策演简卡罪判担州静退既衣您宗积余痛检差富灵协角占配征修皮挥胜降阶审沉坚善妈刘读超免压银买皇养伊怀执副乱抗犯追帮宣佛岁航优怪香著田铁控税左右份穿艺背阵草脚概恶块顿敢守酒岛托央户烈洋哥索胡款靠评版宝座释景顾弟登货互付伯慢欧换闻危忙核暗姐介坏讨丽良序升监临亮露永呼味野架域沙掉括舰鱼杂误湾吉减编楚肯测败屋跑梦散温困剑渐封救贵枪缺楼县尚毫移娘朋画班智亦耳恩短掌恐遗固席松秘谢鲁遇康虑幸均销钟诗藏赶剧票损忽巨炮旧端探湖录叶春乡附吸予礼港雨板庭妇归睛饭额含顺输摇招婚脱补谓督毒油疗旅泽材灭逐莫笔亡鲜词圣择寻厂睡博勒烟授诺伦岸奥唐卖俄炸载洛健堂旁宫喝借君禁阴园谋宋避抓荣姑孙逃牙束跳顶玉镇雪午练迫爷篇肉嘴馆遍凡础洞卷坦牛宁纸诸训私庄祖丝翻暴森塔默握戏隐熟骨访弱蒙歌店鬼软典欲萨伙遭盘爸扩盖弄雄稳忘亿刺拥徒姆杨齐赛趣曲刀床迎冰虚玩析窗醒妻透购替塞努休虎扬途侵刑绿兄迅套贸毕唯谷轮库迹尤竞街促延震弃甲伟麻川申缓潜闪售灯针哲络抵朱埃抱鼓植纯夏忍页杰筑折郑贝尊吴秀混臣雅振染盛怒舞圆搞狂措姓残秋培迷诚宽宇猛摆梅毁伸摩盟末乃悲拍丁赵硬麦蒋操耶阻订彩抽赞魔纷沿喊违妹浪汇币丰蓝殊献桌瓦莱援译夺汽烧距裁偏符勇触课敬哭懂墙袭召罚侠厅拜巧侧韩冒债曼融惯享戴童犹乘挂奖绍厚纵障讯涉彻刊丈爆乌役描洗玛患妙镜唱烦签仙彼弗症仿倾牌陷鸟轰咱菜闭奋庆撤泪茶疾缘播朗杜奶季丹狗尾仪偷奔珠虫驻孔宜艾桥淡翼恨繁寒伴叹旦愈潮粮缩罢聚径恰挑袋灰捕徐珍幕映裂泰隔启尖忠累炎暂估泛荒偿横拒瑞忆孤鼻闹羊呆厉衡胞零穷舍码赫婆魂灾洪腿胆津俗辩胸晓劲贫仁偶辑邦恢赖圈摸仰润堆碰艇稍迟辆废净凶署壁御奉旋冬矿抬蛋晨伏吹鸡倍糊秦盾杯租骑乏隆诊奴摄丧污渡旗甘耐凭扎抢绪粗肩梁幻菲皆碎宙叔岩荡综爬荷悉蒂返井壮薄悄扫敏碍殖详迪矛霍允幅撒剩凯颗骂赏液番箱贴漫酸郎腰舒眉忧浮辛恋餐吓挺励辞艘键伍峰尺昨黎辈贯侦滑券崇扰宪绕趋慈乔阅汗枝拖墨胁插箭腊粉泥氏彭拔骗凤慧媒佩愤扑龄驱惜豪掩兼跃尸肃帕驶堡届欣惠册储飘桑闲惨洁踪勃宾频仇磨递邪撞拟滚奏巡颜剂绩贡疯坡瞧截燃焦殿伪柳锁逼颇昏劝呈搜勤戒驾漂饮曹朵仔柔俩孟腐幼践籍牧凉牲佳娜浓芳稿竹腹跌逻垂遵脉貌柏狱猜怜惑陶兽帐饰贷昌叙躺钢沟寄扶铺邓寿惧询汤盗肥尝匆辉奈扣廷澳嘛董迁凝慰厌脏腾幽怨鞋丢埋泉涌辖躲晋紫艰魏吾慌祝邮吐狠鉴械咬邻赤挤弯椅陪割揭韦悟聪雾锋梯猫祥阔誉筹丛牵鸣沈阁穆屈旨袖猎臂蛇贺柱抛鼠瑟戈牢逊迈欺吨琴衰瓶恼燕仲诱狼池疼卢仗冠粒遥吕玄尘冯抚浅敦纠钻晶岂峡苍喷耗凌敲菌赔涂粹扁亏寂煤熊恭湿循暖糖赋抑秩帽哀宿踏烂袁侯抖夹昆肝擦猪炼恒慎搬纽纹玻渔磁铜齿跨押怖漠疲叛遣兹祭醉拳弥斜档稀捷肤疫肿豆削岗晃吞宏癌肚隶履涨耀扭坛拨沃绘伐堪仆郭牺歼墓雇廉契拼惩捉覆刷劫嫌瓜歇雕闷乳串娃缴唤赢莲霸桃妥瘦搭赴岳嘉舱俊址庞耕锐缝悔邀玲惟斥宅添挖呵讼氧浩羽斤酷掠妖祸侍乙妨贪挣汪尿莉悬唇翰仓轨枚盐览傅帅庙芬屏寺胖璃愚滴疏萧姿颤丑劣柯寸扔盯辱匹俱辨饿蜂腔郁溃谨糟葛苗肠忌溜鸿爵鹏鹰笼丘桂滋聊挡纲肌茨壳痕碗穴膀卓贤卧膜毅锦欠哩函茫昂薛皱夸豫胃舌剥傲拾窝睁携陵哼棉晴铃填饲渴吻扮逆脆喘罩卜炉柴愉绳胎蓄眠竭喂傻慕浑奸扇柜悦拦诞饱乾泡贼亭夕爹酬儒姻卵氛泄杆挨僧蜜吟猩遂狭肖甜霞驳裕顽於摘矮秒卿畜咽披辅勾盆疆赌塑畏吵囊嗯泊肺骤缠冈羞瞪吊贾漏斑涛悠鹿俘锡卑葬铭滩嫁催璇翅盒蛮矣潘歧赐鲍锅廊拆灌勉盲宰佐啥胀扯禧辽抹筒棋裤唉朴咐孕誓喉妄拘链驰栏逝窃艳臭纤玑棵趁匠盈翁愁瞬婴孝颈倘浙谅蔽畅赠妮莎尉冻跪闯葡後厨鸭颠遮谊圳吁仑辟瘤嫂陀框谭亨钦庸歉芝吼甫衫摊宴嘱衷娇陕矩浦讶耸裸碧摧薪淋耻胶屠鹅饥盼脖虹翠崩账萍逢赚撑翔倡绵猴枯巫昭怔渊凑溪蠢禅阐旺寓藤匪伞碑挪琼脂谎慨菩萄狮掘抄岭晕逮砍掏狄晰罕挽脾舟痴蔡剪脊弓懒叉拐喃僚捐姊骚拓歪粘柄坑陌窄湘兆崖骄刹鞭芒筋聘钩棍嚷腺弦焰耍俯厘愣厦恳饶钉寡憾摔叠惹喻谱愧煌徽溶坠煞巾滥洒堵瓷咒姨棒郡浴媚稣淮哎屁漆淫巢吩撰啸滞玫硕钓蝶膝姚茂躯吏猿寨恕渠戚尘虹你您好谢谢讲说读听写时对错开关门问间问题请让该应该还这那些什么怎样为因为所以但是如果虽然然后可以可能需要想要觉得认为知道明白喜欢爱看见听到说话告诉回答学习工作生活时间今天明天昨天现在以后以前早上下午晚上年月日星期一二三四五六七八九十百千万亿第一第二第三我们他们她们你们自己大家别人朋友家人父母爸爸妈妈哥哥姐姐弟弟妹妹儿子女儿孩子先生小姐老师学生医生同事公司学校医院商店饭店酒店机场车站火车飞机汽车自行车走路跑步吃饭喝水睡觉起床房间房子家里城市地方中国台湾香港澳门日本美国英国法国德国韩国世界国家地区语言中文英文日文历史文化经济政治社会教育科技电脑手机网络网站邮件地址电话名字叫做认识觉得希望帮助解决安排准备开始结束继续完成成功失败重要简单复杂容易困难快乐幸福健康安全自由平静安静美丽漂亮可爱聪明努力认真负责"
const extras = "這個們來時會對過發後裡麼與長機關點業將兩間問還進實軍者無體見產新為當沒動現學經從於著種樣理開門東聲員處義認條氣題爾電數報結聽卻達強難權設記據邊張該規萬覺術確傳師觀讓識帶導爭運飛風辦議證轉準單羅愛擊備連調質團價黨華級離亞請際約復斷滿視須寫稱嗎嗎嗎嗎務場計區隊馬書則與嗎"
const zhFrequency = new Set([...common, ...extras]);

function latinReadability(text) {
  if (!text) return 0;
  let readable = 0;
  let length = 0;
  for (const character of text) {
    length += 1;
    const code = character.codePointAt(0);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xc0 && code <= 0x24f)
    ) {
      readable += 1;
    } else if (code >= 0xa0 && code <= 0xbf) {
      // Latin-1 symbols such as § and ¦ are usually evidence of a mis-decoded
      // CJK byte stream, not intentional prose.
      readable += 0.1;
    }
  }
  return readable / Math.max(1, length);
}

function cjkRatio(text) {
  if (!text) return 0;
  let count = 0;
  for (const character of text) {
    const code = character.codePointAt(0);
    if (code >= 0x3400 && code <= 0x9fff) count += 1;
  }
  return count / [...text].length;
}

function scoreDecodedText(text) {
  let score = 0;
  let length = 0;
  for (const character of text) {
    length += 1;
    const code = character.codePointAt(0);
    if (zhFrequency.has(character)) score += 4;
    else if (code >= 0x4e00 && code <= 0x9fff) score += 1;
    else if (code >= 0x3400 && code <= 0x4dbf) score -= 4;
    else if (code >= 0x20000 && code <= 0x2a6df) score -= 6;
    else if (code >= 0xe000 && code <= 0xf8ff) score -= 8;
    else if (code >= 0xf900 && code <= 0xfaff) score -= 3;
    else if (
      code < 0x20 &&
      character !== '\n' &&
      character !== '\r' &&
      character !== '\t'
    ) {
      score -= 8;
    } else {
      score += 0.2;
    }
  }
  return score / Math.max(1, length);
}

const FALLBACK_ENCODINGS = ['gb18030', 'big5', 'windows-1252'];

export function decodeMarkdownForConversion(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);

  try {
    return {
      ...decodeMarkdown(buffer),
      needsEncodingConversion: false
    };
  } catch (utf8Error) {
    if (/NUL|binary/iu.test(String(utf8Error?.message))) {
      throw utf8Error;
    }

    const candidates = [];
    for (const encoding of FALLBACK_ENCODINGS) {
      try {
        candidates.push({
          text: new TextDecoder(encoding, { fatal: true }).decode(buffer),
          encoding
        });
      } catch {
        // Try the next conservative text encoding.
      }
    }
    if (!candidates.length) {
      throw utf8Error;
    }

    const latin = candidates.find((candidate) => candidate.encoding === 'windows-1252');
    const latinLooksRight =
      latin &&
      cjkRatio(latin.text) < 0.05 &&
      latinReadability(latin.text) >= 0.8 &&
      /[a-z\u00c0-\u024f]/iu.test(latin.text);

    const chosen = latinLooksRight
      ? latin
      : candidates.reduce((best, candidate) =>
          scoreDecodedText(candidate.text) > scoreDecodedText(best.text)
            ? candidate
            : best
        );

    return {
      text: chosen.text,
      encoding: chosen.encoding,
      bom: false,
      needsEncodingConversion: true
    };
  }
}

export function encodeMarkdown(text, { bom = false } = {}) {
  const body = Buffer.from(String(text ?? ''), 'utf8');
  return bom ? Buffer.concat([UTF8_BOM, body]) : body;
}

export async function atomicWriteFile(
  filePath,
  data,
  {
    open = openFile,
    replace = rename,
    remove = unlink,
    nonce = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  } = {}
) {
  const temporaryPath = join(
    dirname(filePath),
    `.${basename(filePath)}.${nonce}.tmp`
  );

  try {
    const handle = await open(temporaryPath, 'wx');
    try {
      await handle.writeFile(data);
      // Flush before rename: a power loss after rename must not leave a
      // truncated file behind a valid directory entry.
      await handle.sync();
    } finally {
      await handle.close();
    }
    await replace(temporaryPath, filePath);
  } catch (error) {
    await remove(temporaryPath).catch(() => {});
    throw error;
  }
}

export function normalizeRecentFiles(entries, limit = RECENT_FILE_LIMIT) {
  if (!Array.isArray(entries)) {
    return [];
  }

  const safeLimit =
    Number.isInteger(limit) && limit > 0 ? limit : RECENT_FILE_LIMIT;
  const seen = new Set();

  return entries
    .filter(
      (entry) =>
        entry &&
        typeof entry.path === 'string' &&
        entry.path.trim() &&
        isDocumentPath(entry.path) &&
        Number.isFinite(Number(entry.openedAt))
    )
    .map((entry) => ({
      path: entry.path,
      name:
        typeof entry.name === 'string' && entry.name.trim()
          ? entry.name
          : basename(entry.path),
      openedAt: Number(entry.openedAt)
    }))
    .sort((left, right) => right.openedAt - left.openedAt)
    .filter((entry) => {
      const key = recentKey(entry.path);
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .slice(0, safeLimit);
}

async function pathExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export class FileService {
  constructor({ userDataPath, dialog, getWindow = null, now = () => Date.now() }) {
    if (typeof userDataPath !== 'string' || !userDataPath) {
      throw new TypeError('userDataPath is required.');
    }
    if (!dialog) {
      throw new TypeError('An Electron dialog adapter is required.');
    }

    this.userDataPath = userDataPath;
    this.dialog = dialog;
    this.getWindow = getWindow;
    this.now = now;
    this.recentPath = join(userDataPath, 'recent-files.json');
  }

  async openDialog() {
    const options = {
      title: '打开 Markdown 文档',
      properties: ['openFile'],
      filters: MARKDOWN_FILTERS
    };
    const window = this.getWindow?.();
    bringWindowForward(window);
    const result = window
      ? await this.dialog.showOpenDialog(window, options)
      : await this.dialog.showOpenDialog(options);

    if (result.canceled || !result.filePaths?.[0]) {
      return null;
    }

    return this.openPath(result.filePaths[0]);
  }

  async readDocument(filePath) {
    assertDocumentPath(filePath);
    const before = await stat(filePath);
    assertDocumentSize(before.size);
    const buffer = await readFile(filePath);
    assertDocumentSize(buffer.length);
    const decoded = decodeMarkdownForConversion(buffer);
    const info = await stat(filePath);

    return {
      path: filePath,
      name: basename(filePath),
      content: decoded.text,
      encoding: decoded.encoding,
      bom: decoded.bom,
      needsEncodingConversion: decoded.needsEncodingConversion,
      size: info.size,
      mtimeMs: info.mtimeMs
    };
  }

  async openPath(filePath) {
    const document = await this.readDocument(filePath);
    await this.touchRecent(filePath).catch(() => {});
    return document;
  }

  async peekPath(filePath) {
    return this.readDocument(filePath);
  }

  async save({
    path: filePath,
    content,
    bom = false,
    expectedMtimeMs = null,
    force = false
  } = {}) {
    assertDocumentPath(filePath);
    if (typeof content !== 'string') {
      throw new TypeError('Document content must be a string.');
    }

    if (!force && expectedMtimeMs !== null && expectedMtimeMs !== undefined) {
      if (!Number.isFinite(Number(expectedMtimeMs))) {
        throw new TypeError('expectedMtimeMs must be a finite number.');
      }
      let current = null;
      try {
        current = await stat(filePath);
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
      if (current && Math.abs(current.mtimeMs - Number(expectedMtimeMs)) > 1) {
        throw new Error(
          `${STALE_FILE_MARKER}: 文件已在磁盘上被其他程序修改，保存已暂停。`
        );
      }
    }

    await atomicWriteFile(filePath, encodeMarkdown(content, { bom }));
    const info = await stat(filePath);
    await this.touchRecent(filePath).catch(() => {});

    return {
      path: filePath,
      name: basename(filePath),
      content,
      encoding: 'utf8',
      bom: Boolean(bom),
      needsEncodingConversion: false,
      size: info.size,
      mtimeMs: info.mtimeMs
    };
  }

  async convertToUtf8(filePath) {
    assertDocumentPath(filePath);
    const before = await stat(filePath);
    assertDocumentSize(before.size);
    const buffer = await readFile(filePath);
    assertDocumentSize(buffer.length);
    const decoded = decodeMarkdownForConversion(buffer);
    await atomicWriteFile(filePath, encodeMarkdown(decoded.text));
    const info = await stat(filePath);
    await this.touchRecent(filePath).catch(() => {});

    return {
      path: filePath,
      name: basename(filePath),
      content: decoded.text,
      text: decoded.text,
      encoding: 'utf8',
      bom: false,
      needsEncodingConversion: false,
      size: info.size,
      mtimeMs: info.mtimeMs
    };
  }

  async saveImage(documentPath, buffer, extension = 'png') {
    assertDocumentPath(documentPath);
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new TypeError('Image data must be a non-empty Buffer.');
    }
    if (buffer.length > MAX_IMAGE_BYTES) {
      throw new Error('图片超过 25 MB，未保存。');
    }

    const normalizedExtension = String(extension ?? '')
      .toLowerCase()
      .replace(/^\./u, '');
    if (!IMAGE_EXTENSIONS.includes(`.${normalizedExtension}`)) {
      throw new Error('Unsupported image extension.');
    }

    const assetsDirectory = join(dirname(documentPath), 'assets');
    await mkdir(assetsDirectory, { recursive: true });

    const stamp = imageStamp(this.now());
    let targetPath = join(assetsDirectory, `image-${stamp}.${normalizedExtension}`);
    let suffix = 2;
    while (await pathExists(targetPath)) {
      targetPath = join(
        assetsDirectory,
        `image-${stamp}-${suffix}.${normalizedExtension}`
      );
      suffix += 1;
    }

    await atomicWriteFile(targetPath, buffer);
    return {
      path: targetPath,
      markdownPath: `assets/${basename(targetPath)}`,
      alt: basename(targetPath)
    };
  }

  async importImage(documentPath, sourcePath) {
    assertDocumentPath(documentPath);
    assertImagePath(sourcePath);
    const info = await stat(sourcePath);
    if (info.size > MAX_IMAGE_BYTES) {
      throw new Error('图片超过 25 MB，未保存。');
    }
    const buffer = await readFile(sourcePath);
    return this.saveImage(
      documentPath,
      buffer,
      extname(sourcePath).slice(1).toLowerCase()
    );
  }

  async saveAs({ content, defaultPath = '未命名.md', bom = false } = {}) {
    if (typeof content !== 'string') {
      throw new TypeError('Document content must be a string.');
    }
    const options = {
      title: '保存 Markdown 文档',
      defaultPath:
        typeof defaultPath === 'string' && defaultPath.trim()
          ? defaultPath
          : '未命名.md',
      filters: MARKDOWN_FILTERS
    };
    const window = this.getWindow?.();
    bringWindowForward(window);
    const result = window
      ? await this.dialog.showSaveDialog(window, options)
      : await this.dialog.showSaveDialog(options);

    if (result.canceled || !result.filePath) {
      return null;
    }

    let targetPath = result.filePath;
    if (!extname(targetPath)) {
      targetPath += '.md';
    }

    return this.save({ path: targetPath, content, bom });
  }

  async readRawRecent() {
    try {
      const raw = await readFile(this.recentPath, 'utf8');
      return normalizeRecentFiles(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  async writeRecent(entries) {
    await mkdir(this.userDataPath, { recursive: true });
    const normalized = normalizeRecentFiles(entries);
    const temporaryPath = `${this.recentPath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, this.recentPath);
    return normalized;
  }

  async touchRecent(filePath) {
    assertDocumentPath(filePath);
    const existing = await this.readRawRecent();
    return this.writeRecent([
      {
        path: filePath,
        name: basename(filePath),
        openedAt: this.now()
      },
      ...existing
    ]);
  }

  async readRecent() {
    const entries = await this.readRawRecent();
    const existing = [];

    for (const entry of entries) {
      if (await pathExists(entry.path)) {
        existing.push(entry);
      }
    }

    if (existing.length !== entries.length) {
      await this.writeRecent(existing);
    }
    return existing;
  }

  async removeRecent(filePath) {
    assertDocumentPath(filePath);
    const key = recentKey(filePath);
    const entries = (await this.readRawRecent()).filter(
      (entry) => recentKey(entry.path) !== key
    );
    return this.writeRecent(entries);
  }

  async getInfo(filePath) {
    assertDocumentPath(filePath);
    try {
      const info = await stat(filePath);
      return {
        path: filePath,
        name: basename(filePath),
        size: info.size,
        mtimeMs: info.mtimeMs
      };
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  toFileUrl(filePath) {
    assertImagePath(filePath);
    return pathToFileURL(filePath).href;
  }

  resolveImage(documentPath, source) {
    const value = String(source ?? '').trim();
    if (!value) return '';
    if (/^https?:/iu.test(value)) return value;
    if (/^data:/iu.test(value)) {
      return /^data:image\/(?:avif|bmp|gif|jpeg|jpg|png|svg\+xml|webp)[;,]/iu.test(
        value
      )
        ? value
        : '';
    }
    if (/^file:/iu.test(value)) {
      try {
        const localPath = fileURLToPath(value);
        return isImagePath(localPath) ? pathToFileURL(localPath).href : '';
      } catch {
        return '';
      }
    }
    if (/^[a-z][a-z0-9+.-]*:/iu.test(value)) return '';
    if (!isDocumentPath(documentPath)) return '';

    const candidate = resolve(dirname(documentPath), value);
    assertImagePath(candidate);
    return pathToFileURL(candidate).href;
  }

  async openFolderDialog() {
    const options = {
      title: '打开文件夹',
      properties: ['openDirectory']
    };
    const window = this.getWindow?.();
    bringWindowForward(window);
    const result = window
      ? await this.dialog.showOpenDialog(window, options)
      : await this.dialog.showOpenDialog(options);

    if (result.canceled || !result.filePaths?.length) {
      return null;
    }

    return this.listFolder(result.filePaths[0]);
  }

  async listFolder(folderPath) {
    assertAbsolutePath(folderPath);
    const normalizedFolder = resolve(folderPath);
    const dirEntries = await readdir(normalizedFolder, { withFileTypes: true });
    const directories = [];
    const files = [];

    for (const entry of dirEntries) {
      const name = entry.name;
      if (!name || name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (name === 'node_modules' || name === 'assets') continue;
        directories.push({
          name,
          path: join(normalizedFolder, name),
          isDirectory: true
        });
      } else if (
        entry.isFile() &&
        hasAllowedExtension(name, MARKDOWN_EXTENSIONS)
      ) {
        files.push({
          name,
          path: join(normalizedFolder, name),
          isDirectory: false
        });
      }
    }

    const byName = (left, right) =>
      left.name.localeCompare(right.name, 'zh-CN', { numeric: true });
    directories.sort(byName);
    files.sort(byName);

    return {
      folderPath: normalizedFolder,
      folderName: basename(normalizedFolder) || normalizedFolder,
      entries: [...directories, ...files].slice(0, 300)
    };
  }

  async clearRecent() {
    return this.writeRecent([]);
  }

  async createFileInFolder(folderPath, fileName) {
    assertAbsolutePath(folderPath);
    let targetName = assertSafeChildName(fileName);
    if (!extname(targetName)) {
      targetName += '.md';
    }
    if (!hasAllowedExtension(targetName, MARKDOWN_EXTENSIONS)) {
      throw new Error('仅支持创建 .md、.markdown 或 .txt 文件。');
    }
    const targetPath = join(resolve(folderPath), targetName);
    if (await pathExists(targetPath)) {
      throw new Error('同名文件已存在。');
    }
    await atomicWriteFile(targetPath, encodeMarkdown(''));
    return {
      path: targetPath,
      name: basename(targetPath)
    };
  }

  async renameDocument(filePath, newName) {
    assertDocumentPath(filePath);
    let targetName = assertSafeChildName(newName);
    if (!extname(targetName)) {
      targetName += extname(filePath) || '.md';
    }
    if (!hasAllowedExtension(targetName, MARKDOWN_EXTENSIONS)) {
      throw new Error('仅支持重命名为 .md、.markdown 或 .txt 文件。');
    }
    const targetPath = join(dirname(filePath), targetName);
    if (recentKey(targetPath) === recentKey(filePath)) {
      return {
        oldPath: filePath,
        newPath: filePath,
        name: basename(filePath)
      };
    }
    if (await pathExists(targetPath)) {
      throw new Error('目标文件名已存在。');
    }

    await rename(filePath, targetPath);

    const oldKey = recentKey(filePath);
    const recent = await this.readRawRecent().catch(() => []);
    if (recent.some((entry) => recentKey(entry.path) === oldKey)) {
      const updated = recent.map((entry) =>
        recentKey(entry.path) === oldKey
          ? { ...entry, path: targetPath, name: basename(targetPath) }
          : entry
      );
      await this.writeRecent(updated).catch(() => {});
    }

    return {
      oldPath: filePath,
      newPath: targetPath,
      name: basename(targetPath)
    };
  }

  async listFolderFilesRecursive(folderPath, limit = 500) {
    assertAbsolutePath(folderPath);
    const rootFolder = resolve(folderPath);
    const queue = [rootFolder];
    const results = [];

    while (queue.length && results.length < limit) {
      const current = queue.shift();
      let dirEntries;
      try {
        dirEntries = await readdir(current, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of dirEntries) {
        const name = entry.name;
        if (!name || name.startsWith('.')) continue;
        const fullPath = join(current, name);
        if (entry.isDirectory()) {
          if (name === 'node_modules' || name === 'assets') continue;
          queue.push(fullPath);
        } else if (
          entry.isFile() &&
          hasAllowedExtension(name, MARKDOWN_EXTENSIONS)
        ) {
          results.push({
            name,
            path: fullPath,
            relativePath: relative(rootFolder, fullPath)
          });
          if (results.length >= limit) break;
        }
      }
    }

    results.sort((left, right) =>
      left.relativePath.localeCompare(right.relativePath, 'zh-CN', {
        numeric: true
      })
    );
    return results;
  }

  async inlineLocalImagesInHtml(html, documentPath) {
    const sourceHtml = String(html ?? '');
    if (!sourceHtml || !isDocumentPath(documentPath)) {
      return sourceHtml;
    }

    const baseDir = dirname(documentPath);
    const matches = [...sourceHtml.matchAll(/<img\b[^>]*\bsrc=(["'])([^"']+)\1/giu)];
    if (!matches.length) {
      return sourceHtml;
    }

    let output = '';
    let lastIndex = 0;

    for (const match of matches) {
      const fullMatch = match[0];
      const quote = match[1];
      const rawSrc = match[2];
      const matchStart = match.index ?? 0;

      output += sourceHtml.slice(lastIndex, matchStart);
      lastIndex = matchStart + fullMatch.length;

      let replacement = fullMatch;
      if (!/^(?:https?:|data:|blob:)/iu.test(rawSrc)) {
        try {
          const decodedSrc = rawSrc.replaceAll('&amp;', '&');
          let candidate = '';
          if (/^file:/iu.test(decodedSrc)) {
            candidate = fileURLToPath(decodedSrc);
          } else {
            candidate = resolve(baseDir, decodedSrc);
            if (!(await pathExists(candidate))) {
              try {
                candidate = resolve(baseDir, decodeURIComponent(decodedSrc));
              } catch {
                // Keep original candidate when URI decoding fails.
              }
            }
          }

          if (isImagePath(candidate)) {
            const info = await stat(candidate);
            const mime = imageMimeForPath(candidate);
            if (info.isFile() && info.size <= MAX_IMAGE_BYTES && mime) {
              const buffer = await readFile(candidate);
              const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`;
              const attrTarget = `src=${quote}${rawSrc}${quote}`;
              replacement = fullMatch.replace(
                attrTarget,
                `src=${quote}${dataUrl}${quote}`
              );
            }
          }
        } catch {
          // Leave missing or unreadable images untouched.
        }
      }

      output += replacement;
    }

    output += sourceHtml.slice(lastIndex);
    return output;
  }
}
