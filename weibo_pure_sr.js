/**
 * Shadowrocket 原生微博去广告与净化脚本（v5）
 * - 开屏广告清理（兼容 sdkad.php 尾部 OK）
 * - 首页删除「全部关注」，打开默认进入「最新微博 / 最新关注」
 * - 首页关注/最新/热门流、他人主页信息流去广告（保护自己发的微博）
 * - 正文下方、评论区上方及评论区内部/转发区去广告
 * - 发现页仅保留搜索框与微博热搜，去掉下方「热点」栏与「这里什么都没有」占位提示
 * - 话题 / 超话 / 热搜页 / cardlist 去广告
 */

const url = ($request && $request.url) || "";
const rawBody = $response && $response.body;

if (!rawBody) {
  $done({});
} else {
  try {
    if (
      url.includes("/ad/preload") ||
      url.includes("/ad/realtime") ||
      url.includes("sdkad.php") ||
      url.includes("wbpullad.lua") ||
      url.includes("/preload/get_ad")
    ) {
      const cleanedSplash = handleSplash(rawBody);
      $done(cleanedSplash ? { body: cleanedSplash } : {});
    } else {
      const obj = JSON.parse(rawBody);

      if (url.includes("/groups/allgroups")) {
        handleAllGroups(obj);
        $done({ body: JSON.stringify(obj) });
      } else if (
        url.includes("/search/finder") ||
        url.includes("/search/container_discover") ||
        url.includes("/search/container_timeline")
      ) {
        const modified = handleDiscover(url, obj);
        $done(modified ? { body: JSON.stringify(obj) } : {});
      } else if (
        url.includes("/statuses/extend") ||
        url.includes("/statuses/container_detail") ||
        url.includes("/comments/mix_comments") ||
        url.includes("/comments/build_comments") ||
        url.includes("/statuses/repost_timeline") ||
        url.includes("/video/comment_half_screen")
      ) {
        const isPureCommentApi =
          url.includes("container_detail_comment") ||
          url.includes("container_detail_mix") ||
          url.includes("mix_comments") ||
          url.includes("build_comments") ||
          url.includes("comment_half_screen");
        handleDetailAndComment(obj, isPureCommentApi);
        $done({ body: JSON.stringify(obj) });
      } else {
        handleFeedAndCards(obj);
        $done({ body: JSON.stringify(obj) });
      }
    }
  } catch (e) {
    $done({});
  }
}

// ==================== 0. 首页分组：删除「全部关注」，默认「最新微博 / 最新关注」 ====================
function handleAllGroups(obj) {
  if (!obj || typeof obj !== "object") return;

  const isAllFollow = (g) => {
    if (!g || typeof g !== "object") return false;
    const t = String(g.title || g.name || "").trim();
    return t === "全部关注";
  };

  const isLatestFollow = (g) => {
    if (!g || typeof g !== "object") return false;
    const t = String(g.title || g.name || "").trim();
    return t === "最新微博" || t === "最新关注";
  };

  const cleanGroupList = (list) => {
    if (!Array.isArray(list)) return list;
    const filtered = list.filter((g) => !isAllFollow(g));
    const latestIdx = filtered.findIndex((g) => isLatestFollow(g));
    if (latestIdx > 0) {
      const [latest] = filtered.splice(latestIdx, 1);
      filtered.unshift(latest);
    }
    return filtered;
  };

  if (Array.isArray(obj.pageDatas)) {
    for (const page of obj.pageDatas) {
      if (!page || typeof page !== "object") continue;
      if (Array.isArray(page.categories)) {
        for (const cat of page.categories) {
          if (cat && Array.isArray(cat.pageDatas)) {
            cat.pageDatas = cleanGroupList(cat.pageDatas);
          }
        }
      }
      if (Array.isArray(page.pageDatas)) {
        page.pageDatas = cleanGroupList(page.pageDatas);
      }
    }
  }

  if (Array.isArray(obj.groups)) {
    obj.groups = cleanGroupList(obj.groups);
  }
}

// ==================== 1. 开屏广告 ====================
function handleSplash(body) {
  let suffix = "";
  let jsonStr = body;
  if (body.endsWith("OK")) {
    suffix = "OK";
    jsonStr = body.slice(0, -2);
  }
  const obj = JSON.parse(jsonStr);
  if (Array.isArray(obj.ads)) obj.ads = [];
  if (Array.isArray(obj.ad_list)) obj.ad_list = [];
  if (obj.cached_ad && Array.isArray(obj.cached_ad.ads)) {
    obj.cached_ad.ads = [];
  }
  if (obj.data && typeof obj.data === "object") {
    if (Array.isArray(obj.data.ad_list)) obj.data.ad_list = [];
    if (Array.isArray(obj.data.ads)) obj.data.ads = [];
    if (obj.data.cached_ad && Array.isArray(obj.data.cached_ad.ads)) {
      obj.data.cached_ad.ads = [];
    }
  }
  if (typeof obj.show_push_splash_ad !== "undefined") {
    obj.show_push_splash_ad = false;
  }
  if (typeof obj.background_delay_display_time !== "undefined") {
    obj.background_delay_display_time = 604800;
  }
  if (typeof obj.lastAdShow_ms !== "undefined") {
    obj.lastAdShow_ms = 86400000;
  }
  if (typeof obj.realtime_ad_video_stall_time !== "undefined") {
    obj.realtime_ad_video_stall_time = 0;
  }
  if (typeof obj.realtime_ad_timeout_duration !== "undefined") {
    obj.realtime_ad_timeout_duration = 0;
  }
  return JSON.stringify(obj) + suffix;
}

// ==================== 2. 首页、他人主页与通用信息流 ====================
function isAdMblog(m) {
  if (!m || typeof m !== "object") return false;

  if (m.mblogtype === 1) return true;
  if (m.ad_state === 1) return true;
  if (m.is_ad === true || m.is_ad === 1) return true;
  if (m.readtimetype === "adMblog") return true;
  if (m.ad_info && typeof m.ad_info === "object" && Object.keys(m.ad_info).length > 0) {
    return true;
  }

  const typeName = String(m.mblogtypename || "").trim();
  if (/广告|热推|商业推广/.test(typeName)) return true;

  const adMark = String(m.ad_mark || "").trim();
  if (/广告|热推|推广/.test(adMark)) return true;

  if (m.page_info && m.page_info.type === "ad") return true;

  // 保护自己发的可编辑微博
  if (m.can_edit === true) return false;

  if (m.promotion && typeof m.promotion === "object") {
    if (Object.keys(m.promotion).length > 0) return true;
  }

  if (m.title && typeof m.title === "object") {
    const t = String(m.title.text || "");
    if (/广告|热推|商业推广/.test(t)) return true;
  }

  return false;
}

function isAdCardNode(node) {
  if (!node || typeof node !== "object") return false;
  if (node.type === "trend" || node.type === "ad") return true;
  if (node.commentAdType || node.adType || node.ad_type) return true;
  if (node.ad_state === 1 || node.is_ad === true || node.is_ad === 1) {
    return true;
  }
  if (node.ad_info && typeof node.ad_info === "object" && Object.keys(node.ad_info).length > 0) {
    return true;
  }
  if (
    node.card_type === 118 ||
    node.card_type === 19 ||
    node.card_type === 217 ||
    node.card_type === 247 ||
    node.card_type === 182 ||
    node.card_type === 208
  ) {
    return true;
  }

  const itemid = String(node.itemid || node.itemId || "");
  if (
    itemid.includes("c_type:51") ||
    itemid.includes("t:51") ||
    /advert|comment_ad|ad_card|_ad\b|sponsor|hongbao|product_ad|bottom_ad|detail_banner|profile_ad/i.test(
      itemid
    )
  ) {
    return true;
  }

  if (node.promotion && typeof node.promotion === "object" && Object.keys(node.promotion).length > 0) {
    return true;
  }

  return false;
}

function filterFeedItems(items) {
  const result = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;

    if (item.type === "trend" || item.type === "ad" || item.commentAdType || item.adType) {
      continue;
    }

    if (item.category === "group" && Array.isArray(item.items)) {
      const sub = filterFeedItems(item.items);
      if (sub.length > 0) {
        item.items = sub;
        result.push(item);
      }
      continue;
    }

    const data = item.data || item;
    if (item.category === "feed" || data.mblog || data.mid || data.idstr) {
      const m = data.mblog || data;
      if (isAdMblog(m)) continue;
      if (isAdCardNode(item) || isAdCardNode(data)) continue;
      result.push(item);
      continue;
    }

    if (isAdCardNode(item) || isAdCardNode(data)) continue;

    if (Array.isArray(data.card_group)) {
      data.card_group = filterCards(data.card_group);
      if (data.card_group.length === 0) continue;
    }

    result.push(item);
  }
  return result;
}

function filterCards(cards) {
  const result = [];
  for (const c of cards) {
    if (!c || typeof c !== "object") continue;
    if (c.mblog) {
      if (isAdMblog(c.mblog)) continue;
      result.push(c);
      continue;
    }
    if (isAdCardNode(c)) continue;
    if (Array.isArray(c.card_group)) {
      c.card_group = filterCards(c.card_group);
      if (c.card_group.length === 0) continue;
    }
    result.push(c);
  }
  return result;
}

function handleFeedAndCards(obj) {
  if (!obj || typeof obj !== "object") return;
  if (Array.isArray(obj.ad)) obj.ad = [];
  if (Array.isArray(obj.advertises)) obj.advertises = [];
  if (Array.isArray(obj.trends)) obj.trends = [];
  if (Array.isArray(obj.interval_cards)) obj.interval_cards = [];
  delete obj.top_card;

  if (Array.isArray(obj.statuses)) {
    obj.statuses = obj.statuses.filter((m) => !isAdMblog(m));
  }
  if (Array.isArray(obj.items)) {
    obj.items = filterFeedItems(obj.items);
  }
  if (Array.isArray(obj.cards)) {
    obj.cards = filterCards(obj.cards);
  }
}

// ==================== 3. 正文下方、评论区上方与评论区内部 ====================
function cleanExtendObject(ext) {
  if (!ext || typeof ext !== "object") return;
  if (Array.isArray(ext.head_cards)) ext.head_cards = [];
  if (Array.isArray(ext.header_cards)) ext.header_cards = [];
  if (Array.isArray(ext.top_cards)) ext.top_cards = [];
  if (Array.isArray(ext.bottom_cards)) ext.bottom_cards = [];
  if (Array.isArray(ext.recommend_cards)) ext.recommend_cards = [];
  if (Array.isArray(ext.related_cards)) ext.related_cards = [];
  if (Array.isArray(ext.hot_cards)) ext.hot_cards = [];
  if (Array.isArray(ext.cards)) ext.cards = filterCards(ext.cards);
  if (Array.isArray(ext.advertises)) ext.advertises = [];
  if (Array.isArray(ext.ad)) ext.ad = [];
  if (Array.isArray(ext.trends)) ext.trends = [];
  delete ext.trend;
  delete ext.reward_info;
  delete ext.vip_tip;
  delete ext.semantic_brand_params;
  delete ext.ad_info;
  delete ext.follow_data;
  delete ext.page_info;
}

function handleDetailAndComment(obj, isPureCommentApi) {
  if (!obj || typeof obj !== "object") return;

  cleanExtendObject(obj);
  if (obj.extend && typeof obj.extend === "object") {
    cleanExtendObject(obj.extend);
  }
  if (obj.detailInfo && typeof obj.detailInfo === "object") {
    cleanExtendObject(obj.detailInfo);
    if (obj.detailInfo.extend && typeof obj.detailInfo.extend === "object") {
      cleanExtendObject(obj.detailInfo.extend);
    }
  }
  if (obj.pageHeader && typeof obj.pageHeader === "object") {
    if (Array.isArray(obj.pageHeader.data && obj.pageHeader.data.items)) {
      obj.pageHeader.data.items = filterCommentItems(
        obj.pageHeader.data.items,
        false
      );
    }
  }

  if (Array.isArray(obj.items)) {
    obj.items = filterCommentItems(obj.items, isPureCommentApi);
  }

  if (Array.isArray(obj.datas)) {
    obj.datas = obj.datas.filter((d) => {
      if (!d || typeof d !== "object") return false;
      if (d.type === 1 || d.type === "trend" || d.type === "ad") return false;
      if (d.adType || d.commentAdType) return false;
      if (d.data && (d.data.card_type || isAdCardNode(d.data))) return false;
      if (d.data && d.data.mblog && isAdMblog(d.data.mblog)) return false;
      return true;
    });
  }

  if (Array.isArray(obj.root_comments)) {
    obj.root_comments = obj.root_comments.filter((c) => {
      if (!c || typeof c !== "object") return false;
      return !isAdCardNode(c);
    });
  }

  if (Array.isArray(obj.reposts)) {
    obj.reposts = obj.reposts.filter((r) => !isAdMblog(r));
  }
}

function filterCommentItems(items, isPureCommentApi) {
  const result = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;

    if (item.type === "trend" || item.type === "ad") continue;
    if (item.commentAdType || item.adType) continue;

    if (item.category === "group" && Array.isArray(item.items)) {
      const sub = filterCommentItems(item.items, isPureCommentApi);
      if (sub.length > 0) {
        item.items = sub;
        result.push(item);
      }
      continue;
    }

    const data = item.data || item;
    if (isAdCardNode(item) || isAdCardNode(data)) continue;

    // 评论区上方/内部插播的推广、好物、相关推荐、广告卡片
    if (item.category === "card") {
      if (isPureCommentApi) continue;
      const itemId = String(item.itemId || item.itemid || data.itemid || "");
      // 保留评论排序/筛选栏等系统功能条，其余推广卡片一律拦截
      const isSystemBar = /comment_header|sort|filter|tab/i.test(itemId);
      if (!isSystemBar) {
        const titleText = String(
          (data.title && (data.title.text || data.title)) ||
            data.desc ||
            data.adType ||
            ""
        );
        if (
          data.card_type ||
          data.promotion ||
          data.ad_info ||
          /广告|荐读|相关推荐|博主好物|热推|推荐|商品|活动|下载/.test(titleText)
        ) {
          continue;
        }
      }
    }

    if (data.mblog && isAdMblog(data.mblog)) continue;

    result.push(item);
  }
  return result;
}

// ==================== 4. 发现页仅保留搜索框与热搜（下方彻底空白） ====================
function makeBlankItems() {
  return [
    {
      category: "card",
      itemId: "sr_blank_keep",
      data: {
        card_type: 11,
        card_group: []
      }
    }
  ];
}

function handleDiscover(reqUrl, obj) {
  if (reqUrl.includes("/search/finder")) {
    let topHeaderHasHot = false;
    if (obj.header && obj.header.data && Array.isArray(obj.header.data.items)) {
      obj.header.data.items = filterOnlyHotSearch(obj.header.data.items);
      topHeaderHasHot = obj.header.data.items.length > 0;
    }

    if (obj.channelInfo && Array.isArray(obj.channelInfo.channels)) {
      const anyChannelHasHot = obj.channelInfo.channels.some((ch) => {
        if (!ch || !ch.payload) return false;
        const p = ch.payload;
        const hItems =
          p.header && p.header.data && Array.isArray(p.header.data.items)
            ? filterOnlyHotSearch(p.header.data.items)
            : [];
        const bItems = Array.isArray(p.items) ? filterOnlyHotSearch(p.items) : [];
        return hItems.length > 0 || bItems.length > 0;
      });

      if (topHeaderHasHot && !anyChannelHasHot) {
        obj.channelInfo.channels = [];
      } else {
        const discoverCh = obj.channelInfo.channels.find(
          (c) =>
            c &&
            (c.en_name === "discover" ||
              c.key === "discover" ||
              c.name === "发现" ||
              c.name === "热点")
        );
        const keptCh = discoverCh || obj.channelInfo.channels[0];
        obj.channelInfo.channels = keptCh ? [keptCh] : [];

        obj.channelInfo.channels.forEach((ch) => {
          if (!ch) return;
          if (ch.name === "热点") ch.name = "";
          if (ch.title === "热点") ch.title = "";
          if (ch.payload) cleanDiscoverPayload(ch.payload);
        });
      }

      if (Array.isArray(obj.channelInfo.moreChannels)) {
        obj.channelInfo.moreChannels = [];
      }
    }

    if (Array.isArray(obj.items)) {
      const keptItems = filterOnlyHotSearch(obj.items);
      obj.items = keptItems.length > 0 ? keptItems : makeBlankItems();
    }

    cleanDiscoverExtra(obj);
    return true;
  }

  if (reqUrl.includes("/search/container_discover")) {
    const isLoadMore =
      /[?&](since_id|max_id|cursor)=[^&]+/.test(reqUrl) ||
      /[?&]page=([2-9]|\d{2,})/.test(reqUrl);
    if (isLoadMore) {
      obj.items = [];
    } else {
      cleanDiscoverPayload(obj);
    }
    cleanDiscoverExtra(obj);
    return true;
  }

  if (reqUrl.includes("/search/container_timeline")) {
    const isNormalSearch =
      /containerid=100103/.test(reqUrl) || /[?&]q=[^&]+/.test(reqUrl);
    const isFullHotList = /containerid=106003/.test(reqUrl);
    if (isNormalSearch || isFullHotList) {
      handleFeedAndCards(obj);
      return true;
    }
    const isLoadMore =
      /[?&](since_id|max_id|cursor)=[^&]+/.test(reqUrl) ||
      /[?&]page=([2-9]|\d{2,})/.test(reqUrl);
    obj.items = isLoadMore ? [] : makeBlankItems();
    cleanDiscoverExtra(obj);
    return true;
  }

  return false;
}

function cleanDiscoverPayload(payload) {
  if (!payload || typeof payload !== "object") return;
  if (
    payload.header &&
    payload.header.data &&
    Array.isArray(payload.header.data.items)
  ) {
    payload.header.data.items = filterOnlyHotSearch(payload.header.data.items);
  }
  if (Array.isArray(payload.items)) {
    const kept = filterOnlyHotSearch(payload.items);
    payload.items = kept.length > 0 ? kept : makeBlankItems();
  }
  delete payload.channelInfo;
  delete payload.channels;
  delete payload.tabs;
  delete payload.tab_list;
  delete payload.sub_channels;
  delete payload.nav_list;
  cleanDiscoverExtra(payload);
}

function filterOnlyHotSearch(items) {
  const kept = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;

    if (item.category === "channel") continue;

    if (item.category === "group" && Array.isArray(item.items)) {
      const sub = filterOnlyHotSearch(item.items);
      if (sub.length > 0) {
        item.items = sub;
        kept.push(item);
      }
      continue;
    }

    const data = item.data || item;
    if (item.category === "feed" || data.mblog) continue;
    if (
      data.card_type === 118 ||
      data.card_type === 19 ||
      data.card_type === 116 ||
      data.promotion
    ) {
      continue;
    }

    const rawTitle = String(data.title || data.name || data.desc || "").trim();
    if (rawTitle === "热点") continue;

    if (data.card_type === 17) {
      cleanHotWordsGroup(data);
      kept.push(item);
      continue;
    }

    if (data.card_type === 11 && Array.isArray(data.card_group)) {
      const hasHot =
        isHotSubCard(data) || data.card_group.some((sub) => isHotSubCard(sub));
      if (hasHot) {
        data.card_group = data.card_group.filter((sub) => {
          if (
            !sub ||
            sub.promotion ||
            sub.is_ad ||
            sub.card_type === 118 ||
            sub.card_type === 19 ||
            sub.card_type === 116
          ) {
            return false;
          }
          if (sub.card_type === 17) {
            cleanHotWordsGroup(sub);
            return true;
          }
          return sub.card_type === 4 || isHotSubCard(sub);
        });
        if (data.card_group.length > 0) kept.push(item);
      }
      continue;
    }

    if (isHotSubCard(data) || isHotSubCard(item)) {
      cleanHotWordsGroup(data);
      kept.push(item);
    }
  }
  return kept;
}

function isHotSubCard(node) {
  if (!node || typeof node !== "object") return false;
  if (node.mblog || node.promotion) return false;
  if (node.card_type === 17) return true;
  if (node.card_type === 118 || node.card_type === 19 || node.card_type === 116) {
    return false;
  }

  const itemid = String(node.itemid || node.itemId || "");
  const title = String(node.title || node.desc || node.title_sub || "").trim();
  if (title === "热点") return false;

  if (
    /hot_search|realtimehot|finder_hot|hotword|hotsearch/i.test(itemid) &&
    !/icon|banner|advert|tab|feed|channel/i.test(itemid)
  ) {
    return true;
  }
  return title.includes("微博热搜") || title.includes("更多热搜");
}

function cleanHotWordsGroup(card) {
  if (!card || !Array.isArray(card.group)) return;
  card.group = card.group.filter((w) => {
    if (!w || typeof w !== "object") return false;
    const desc = String(w.desc || w.title || "");
    const scheme = String(w.scheme || "");
    if (desc.includes("更多热搜") || scheme.includes("106003")) return true;
    if (w.promotion || w.is_ad || w.ad_type) return false;
    if (/^(荐|商|广|新商)$/.test(String(w.icon_desc || "").trim())) return false;
    const itemid = String(w.itemid || "");
    if (itemid.includes("t:51") || itemid.includes("c_type:51")) return false;
    if (/[?&]is_ad=1/.test(scheme)) return false;
    return true;
  });
}

function cleanDiscoverExtra(obj) {
  if (!obj || typeof obj !== "object") return;
  if (obj.loadedInfo) {
    delete obj.loadedInfo.headers;
    delete obj.loadedInfo.headerBack;
    delete obj.loadedInfo.theme;
    obj.loadedInfo.no_more = true;
  }
  if (obj.pageInfo) {
    delete obj.pageInfo.since_id;
    delete obj.pageInfo.max_id;
    delete obj.pageInfo.next_cursor;
  }
  delete obj.since_id;
  delete obj.max_id;
  delete obj.next_cursor;
  delete obj.bottom_tips;
  delete obj.header_banner;
  delete obj.empty_tip;
  delete obj.empty_msg;
  delete obj.no_data_tip;
}
