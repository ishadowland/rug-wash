import { describe, it, expect } from 'vitest';
import { shareCaption, shareHint, GAME_URL, POSTER_SIZE } from '../src/render/sharePoster.js';

describe('分享文案与平台提示', () => {
  const score = { levelName: '宠物乐园', finalScore: 928, stars: 3, title: '洗毯宗师' };

  it('文案里有关卡、分数、星级和链接', () => {
    const c = shareCaption(score);
    expect(c).toContain('宠物乐园');
    expect(c).toContain('928');
    expect(c).toContain('★★★');
    expect(c).toContain(GAME_URL);
    expect(c).toContain('#解压游戏');
  });

  it('带话题标签，方便直接粘贴发布', () => {
    const c = shareCaption(score);
    expect(c.split('\n').length).toBeGreaterThanOrEqual(3);
    expect(c).toMatch(/#\S+/);
  });

  it('每个平台都有可执行的操作步骤', () => {
    for (const p of ['xhs', 'douyin', 'tiktok', 'wechat']) {
      const hint = shareHint(p);
      expect(hint.length).toBeGreaterThan(10);
      expect(hint).toMatch(/小红书|抖音|TikTok|微信/);
    }
  });

  it('未知平台给通用说明', () => {
    expect(shareHint('other')).toContain('分享');
  });

  it('海报尺寸是 3:4（小红书 / 抖音通用长图比例）', () => {
    expect(POSTER_SIZE.w / POSTER_SIZE.h).toBeCloseTo(0.75, 2);
  });
});
