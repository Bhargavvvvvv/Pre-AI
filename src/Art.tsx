import {
  FaTwitter,
  FaInstagram,
  FaRedditAlien,
  FaYoutube,
  FaTiktok,
  FaStackExchange,
} from "react-icons/fa";
import type { Board, Find } from "../shared/archive";
const brand = {
  Twitter: FaTwitter,
  Instagram: FaInstagram,
  Reddit: FaRedditAlien,
  YouTube: FaYoutube,
  TikTok: FaTiktok,
  "Stack Exchange": FaStackExchange,
};
export function Platform({ name }: { name: Board }) {
  const Icon = brand[name];
  return (
    <span className="brand" data-brand={name}>
      <Icon aria-hidden />
      {name}
    </span>
  );
}
const art: Record<string, string[]> = {
  Cup: [
    "...##########...",
    "...#wyyyyyyo#...",
    ".###wyyyyyyo###.",
    "#yy#wywyyyyo#yy#",
    "#yo#wywyyyyo#oy#",
    "#yo#wywyyyyo#oy#",
    ".#y#yyyyyyyo#y#.",
    "..###yyyyyo###..",
    ".....#yyoo#.....",
    "......####......",
    "......#yo#......",
    ".....#wyyz#.....",
    "....########....",
    "...#bbbbbbbb#...",
    "...#bbyyyybb#...",
    "...##########...",
  ],
  Star: [
    ".......##.......",
    "......#wy#......",
    "......#wy#......",
    ".....#wyyy#.....",
    ".....#wyyy#.....",
    ".####wyyyyy####.",
    "#wwwwyyyyyyyyyo#",
    ".#yyyyyyyyyyyo#.",
    "..#yyyyyyyyyo#..",
    "...#yyyyyyyo#...",
    "...#yyyyyyyo#...",
    "...#yyyyyyyo#...",
    "..#yyyyooyyyo#..",
    "..#yyo####yoo#..",
    "..#o##....##o#..",
    "..##........##..",
  ],
  Candle: [
    "........#.......",
    ".......#o#......",
    "......#yo#......",
    "......#yy#......",
    ".......##.......",
    ".......#........",
    ".....######.....",
    "....#wwwwwp#....",
    "....#wwppwp#....",
    "....#wpprwp#....",
    "....#wppprr#....",
    "....#wppppr#....",
    "....#wppppr#....",
    "..###wppppr###..",
    "..#oyyyyyyyyo#..",
    "...##########...",
  ],
  Potato: [
    ".........####...",
    ".......##yyyo#..",
    "......#ywwyyoo#.",
    ".....#ywwyoyyo#.",
    "....#ywyyyyyoo#.",
    "...#yyyoyyyyoz#.",
    "..#yyoyyyyyyoz#.",
    "..#yyyyyyoyooz#.",
    ".#ywyyyoyyyozz#.",
    ".#ywyyyyyyooz#..",
    ".#yyyoyyyoozz#..",
    ".#oyyyyyozzz#...",
    "..#ooyoozzz#....",
    "...#zzzzz##.....",
    "....#####.......",
  ],
  Egg: [
    "......####......",
    ".....#wwyy#.....",
    "....#wwyyyo#....",
    "...#wwyyyyyo#...",
    "...#wwyyyyyo#...",
    "..#wwyyyyyyyo#..",
    "..#wyyyyyyyyo#..",
    ".#wwyyyyyyyyoo#.",
    ".#wyyyyyyyyyoo#.",
    ".#wyyyyyyyyyoo#.",
    ".#yyyyyyyyyyoo#.",
    "..#yyyyyyyyoo#..",
    "..#oyyyyyyooo#..",
    "...#oooooooz#...",
    "....########....",
  ],
  Disk: [
    ".##############.",
    ".#bb#wwwwbw#bl#.",
    ".#bb#wwwwbw#bb#.",
    ".#bb#wwwwbw#bb#.",
    ".#bb#wwwwww#bb#.",
    ".#bb########bb#.",
    ".#bbbbbbbbbbbb#.",
    ".#bbbbbbbbbbbb#.",
    ".#b##########b#.",
    ".#b#wwwwwwww#b#.",
    ".#b#wlwwwwlw#b#.",
    ".#b#wwwwwwww#b#.",
    ".#b#rrrrrrrr#b#.",
    ".#b#rrrrrrrr#b#.",
    ".##############.",
  ],
};
export function Pixel({
  kind,
  size = 26,
  hue = 0,
}: {
  kind: string;
  size?: number;
  hue?: number;
}) {
  const colors: Record<string, string> = {
    "#": "#201d34",
    w: "#fff9df",
    y: "#ffce35",
    o: "#f99728",
    z: "#b85826",
    b: "#52496a",
    p: "#ff9db7",
    r: "#df4a77",
    l: "#8cddff",
  };
  if (kind === "Brain")
    return (
      <img
        width={size}
        src="/brain.svg"
        alt=""
        style={{ filter: "hue-rotate(" + hue + "deg)" }}
      />
    );
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      style={{ filter: "hue-rotate(" + hue + "deg)" }}
    >
      {(art[kind] || art.Cup).map((row, y) =>
        row
          .split("")
          .map(
            (ch, x) =>
              ch !== "." && (
                <rect
                  key={x + "," + y}
                  x={x}
                  y={y}
                  width="1"
                  height="1"
                  fill={colors[ch]}
                />
              ),
          ),
      )}
    </svg>
  );
}
export function Trophy({ item }: { item: Find }) {
  const hash = parseInt(item.id.slice(0, 6), 16) || 0;
  return (
    <span className="prize">
      <Pixel
        kind={item.trophy || "Cup"}
        size={94}
        hue={item.collector === "museum" ? 0 : hash % 360}
      />
      <svg
        viewBox="0 0 36 10"
        width="120"
        shapeRendering="crispEdges"
        aria-hidden
      >
        <path fill="#241f38" d="M4 0h28v3h2v3h2v4H0V6h2V3h2z" />
        <path fill="#745471" d="M5 1h26v3H5zM3 4h30v2H3zM1 7h34v2H1z" />
        <path fill="#ffcc5d" d="M11 2h14v4H11z" />
        {Array.from({ length: 6 }, (_, i) => (
          <rect
            key={i}
            x={12 + i * 2}
            y={3}
            width={1}
            height={1 + ((hash >> i) & 1)}
            fill="#bc6525"
          />
        ))}
      </svg>
    </span>
  );
}
