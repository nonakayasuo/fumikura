import { NextResponse, type NextRequest } from "next/server";
import { allowedAccess } from "./access";

// 開けるのは、このパソコンの中と、自分の Tailscale のネットワークの端末だけ（access.ts）
export function middleware(req: NextRequest) {
  if (!allowedAccess(req.headers)) return new NextResponse("この画面は、このパソコンか、自分の Tailscale のネットワークにある端末からだけ開けます", { status: 403 });
  return NextResponse.next();
}

export const config = { matcher: "/:path*" };
