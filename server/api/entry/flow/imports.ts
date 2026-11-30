import prisma from "~~/server/lib/prisma";
import { isCalendarDate, isCurrencyCode, readOriginalMoney } from "~~/shared/utils/smart-entry";

/**
 * @swagger
 * /api/entry/flow/imports:
 *   post:
 *     summary: 批量导入流水记录
 *     tags: ["Flow"]
 *     security:
 *       - Authorization: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             bookId: string 账本ID
 *             mode: string 导入模式（add-追加，overwrite-覆盖）
 *             flows: [] #[Flow流水记录数组]
 *     responses:
 *       200:
 *         description: 导入成功
 *         content:
 *           application/json:
 *             schema:
 *               Result:
 *                 d: number 导入的记录数量
 *       400:
 *         description: 导入失败
 *         content:
 *           application/json:
 *             schema:
 *               Error: {
 *                 message: "请先选择账本"
 *               }
 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event); // 获取请求体

  if (!body.bookId) {
    return error("请先选择账本");
  }

  // add/overwrite
  const mode = String(body.mode);
  const flows: unknown = body.flows;
  if (!Array.isArray(flows) || !flows.length ||
      flows.some(flow => !flow || typeof flow !== "object" || Array.isArray(flow))) {
    return error("没有可导入的流水记录");
  }
  const userId = await getUserId(event);
  const bookId = String(body.bookId);
  const member = userId && await prisma.book.findFirst({ where: { bookId, userId }, select: { id: true } });
  if (!member) {
    return error("你没有这个账本的访问权限");
  }
  const datas: any[] = [];
  flows.forEach((flow) => {
    const originalMoney = readOriginalMoney(flow.originalMoney);
    const hasFx = originalMoney !== null && typeof flow.currency === "string" &&
      isCurrencyCode(flow.currency) && typeof flow.fxRate === "number" &&
      Number.isFinite(flow.fxRate) && flow.fxRate > 0 && typeof flow.fxDate === "string" &&
      isCalendarDate(flow.fxDate) && flow.fxDate <= flow.day;
    datas.push({
      userId,
      bookId,
      name: flow.name,
      day: flow.day,
      description: flow.description,
      flowType: flow.flowType,
      invoice: flow.invoice ? String(flow.invoice) : null,
      money: Number(flow.money),
      payType: flow.payType,
      industryType: flow.type ? flow.type : flow.industryType || "",
      attribution: flow.attribution,
      ...(hasFx && {
        originalMoney,
        currency: flow.currency,
        fxRate: flow.fxRate,
        fxDate: flow.fxDate,
        origin: typeof flow.origin === "string" ? flow.origin : null,
      }),
    });
  });
  const create = prisma.flow.createMany({ data: datas });
  if (mode === "overwrite") {
    const [, created] = await prisma.$transaction([
      prisma.flow.deleteMany({ where: { bookId } }),
      create,
    ]);
    return success(created);
  }
  const created = await create;
  return success(created);
});
