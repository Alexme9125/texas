import {
  useEffect,
  useId,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Spade, Heart, Club, Diamond, X } from "@phosphor-icons/react";
import type { Card as CardType } from "../shared/types";

const suitIcons = { s: Spade, h: Heart, c: Club, d: Diamond };
const suitNames = { s: "黑桃", h: "红桃", c: "梅花", d: "方块" };
export function Card({
  card,
  back = false,
  ghost,
  small = false,
  delay = 0,
  className = "",
}: {
  card?: CardType;
  back?: boolean;
  ghost?: string;
  small?: boolean;
  delay?: number;
  className?: string;
}) {
  if (ghost)
    return (
      <div
        className={`playing-card ghost ${small ? "small" : ""} ${className}`}
        aria-label={`${ghost}尚未发出`}
      >
        <Spade weight="thin" />
        <small>{ghost}</small>
      </div>
    );
  if (back || !card)
    return (
      <div
        className={`playing-card card-back ${small ? "small" : ""} ${className}`}
        style={{ "--deal-delay": `${delay}ms` } as CSSProperties}
        aria-label="未公开的底牌"
      >
        <img src="/assets/card-back.png" alt="" draggable="false" />
      </div>
    );
  const Suit = suitIcons[card.suit],
    rank =
      ({ 11: "J", 12: "Q", 13: "K", 14: "A" } as Record<number, string>)[
        card.rank
      ] ?? String(card.rank);
  return (
    <div
      className={`playing-card card-front ${card.suit === "h" || card.suit === "d" ? "red" : ""} ${small ? "small" : ""} ${className}`}
      style={{ "--deal-delay": `${delay}ms` } as CSSProperties}
      aria-label={`${suitNames[card.suit]}${rank}`}
    >
      <div className="card-index">
        <b>{rank}</b>
        <Suit weight="fill" />
      </div>
      <Suit className="card-pip" weight="fill" />
      <div className="card-index bottom">
        <b>{rank}</b>
        <Suit weight="fill" />
      </div>
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
  className = "",
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    ref.current?.showModal();
    return () => ref.current?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal ${className}`}
      aria-labelledby={id}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-inner">
        <button
          className="icon-button close-modal"
          onClick={onClose}
          aria-label="关闭对话框"
        >
          <X />
        </button>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
export function Rules() {
  return (
    <div className="rules-content">
      <p className="muted">标准 52 张牌 · 无上限德州 · TDA 完整加注规则</p>
      <p>
        每人两张底牌，公共牌依次发出三张翻牌、一张转牌、一张河牌。从七张牌中任选最好的五张，也可以完全使用公共牌。花色不分大小。
      </p>
      <h3>轮到你时</h3>
      <p>
        没人下注可以过牌；面对下注可弃牌、跟注或加注。筹码不够跟注时可以全押。两人局庄家为小盲，翻牌前先行动，翻牌后后行动。
      </p>
      <h3>加注不是每次翻倍</h3>
      <p>
        大盲 100，加注到 300 的增量是 200，下次最低加注至
        500。输入框是本轮下注的<strong>总额</strong>
        。不足额全押不会重置最小加注增量，已行动者须面对累计完整加注才能再次加注。
      </p>
      <h3>牌型从大到小</h3>
      <p>
        同花顺（含皇家同花顺） → 四条 → 葫芦 → 同花 → 顺子 → 三条 → 两对 → 一对
        → 高牌。A 可以组成
        A2345。比较完整五张牌；完全相同则平分，各边池独立结算，余下的 1 Token
        按庄家左侧顺序分配。
      </p>
      <h3>这一桌的约定</h3>
      <p>
        盲注固定。每手结束后可以站起；新入座从下一手开始。在座玩家离房会结束整场，本手未结算的投入全部退回，已结算的输赢保留。短时断线暂停牌局，保留
        30 秒重连时间；普通行动限时 25 秒，超时可过牌则过牌，否则弃牌。
      </p>
      <p>
        输光后答对小学数学题，可领取 20
        个大盲的救济，下一手生效。机器人输光后暂时离场。Tokens 是游戏积分。
      </p>
      <div className="rule-links">
        <a
          href="https://www.pokertda.com/view-poker-tda-rules/"
          target="_blank"
          rel="noreferrer"
        >
          TDA 规则 ↗
        </a>
        <a
          href="https://www.pokerstars.com/poker/games/texas-holdem/"
          target="_blank"
          rel="noreferrer"
        >
          德州玩法 ↗
        </a>
      </div>
    </div>
  );
}
