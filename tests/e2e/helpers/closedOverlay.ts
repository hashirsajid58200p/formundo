import { expect, type CDPSession, type Page } from '@playwright/test';

interface CdpDomNode {
  nodeId: number;
  backendNodeId: number;
  nodeType: number;
  nodeName: string;
  nodeValue?: string;
  attributes?: string[];
  children?: CdpDomNode[];
  shadowRoots?: CdpDomNode[];
}

function getAttr(node: CdpDomNode, name: string): string | undefined {
  if (!node.attributes) return undefined;
  for (let i = 0; i < node.attributes.length; i += 2) {
    if (node.attributes[i] === name) {
      return node.attributes[i + 1];
    }
  }
  return undefined;
}

function getNodeText(node: CdpDomNode): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  let out = '';
  for (const child of node.children ?? []) {
    const piece = getNodeText(child);
    if (!piece) continue;
    if (out) {
      const prevChar = out[out.length - 1] ?? '';
      const nextChar = piece[0] ?? '';
      const needsSpace =
        child.nodeType === 1 ||
        (/[A-Za-z0-9]/.test(prevChar) && /[A-Za-z0-9]/.test(nextChar));
      if (needsSpace && !/\s$/.test(out) && !/^\s/.test(piece)) {
        out += ' ';
      }
    }
    out += piece;
  }
  return out;
}

function walkNodes(node: CdpDomNode, visit: (n: CdpDomNode) => void): void {
  visit(node);
  for (const sr of node.shadowRoots ?? []) {
    walkNodes(sr, visit);
  }
  for (const child of node.children ?? []) {
    walkNodes(child, visit);
  }
}

async function getClosedOverlayRoot(
  cdp: CDPSession
): Promise<{ hostNode: CdpDomNode; shadowRoot: CdpDomNode } | null> {
  await cdp.send('DOM.enable');
  const { root } = (await cdp.send('DOM.getDocument', {
    depth: -1,
    pierce: true,
  })) as { root: CdpDomNode };

  let hostNode: CdpDomNode | null = null;
  walkNodes(root, (n) => {
    if (!hostNode && getAttr(n, 'data-formundo-ui') === 'true') {
      hostNode = n;
    }
  });
  if (!hostNode) return null;
  const sr = (hostNode as CdpDomNode).shadowRoots?.[0] ?? null;
  if (!sr) return null;
  return { hostNode, shadowRoot: sr };
}

function findInSubtree(
  root: CdpDomNode,
  predicate: (node: CdpDomNode) => boolean
): CdpDomNode | null {
  let found: CdpDomNode | null = null;
  walkNodes(root, (n) => {
    if (!found && predicate(n)) {
      found = n;
    }
  });
  return found;
}

async function getBoxCenter(
  cdp: CDPSession,
  backendNodeId: number
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  try {
    const { model } = (await cdp.send('DOM.getBoxModel', { backendNodeId })) as {
      model: { border: number[]; width: number; height: number };
    };
    const q = model.border;
    if (!q || q.length < 8 || model.width <= 0 || model.height <= 0) return null;
    const xs = [q[0]!, q[2]!, q[4]!, q[6]!];
    const ys = [q[1]!, q[3]!, q[5]!, q[7]!];
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    return {
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      width: maxX - minX,
      height: maxY - minY,
    };
  } catch {
    return null;
  }
}

export interface ClosedOverlayHandle {
  isTestIdVisible(testId: string): Promise<boolean>;
  waitForTestId(testId: string, timeoutMs?: number): Promise<void>;
  waitForTestIdHidden(testId: string, timeoutMs?: number): Promise<void>;
  getTextByTestId(testId: string): Promise<string>;
  getAllText(): Promise<string>;
  clickByTestId(testId: string, timeoutMs?: number): Promise<void>;
  clickButton(matcher: string | RegExp, withinTestId?: string, timeoutMs?: number): Promise<void>;
  getComputedStyleByTestId(testId: string): Promise<Record<string, string>>;
  dispose(): Promise<void>;
}

/**
 * Inspects and interacts with FormUndo's CLOSED Shadow DOM via Chromium DevTools Protocol (CDP),
 * dispatching real browser-native mouse clicks (isTrusted === true) without any test backdoor in src/.
 */
export async function attachClosedOverlay(page: Page): Promise<ClosedOverlayHandle> {
  const cdp = await page.context().newCDPSession(page);

  const findTestIdNode = async (testId: string): Promise<CdpDomNode | null> => {
    const res = await getClosedOverlayRoot(cdp);
    if (!res) return null;
    return findInSubtree(res.shadowRoot, (n) => getAttr(n, 'data-testid') === testId);
  };

  const matchButton = (node: CdpDomNode, matcher: string | RegExp): boolean => {
    if (node.nodeName.toLowerCase() !== 'button') return false;
    const text = getNodeText(node).replace(/\s+/g, ' ').trim();
    const aria = (getAttr(node, 'aria-label') ?? '').trim();
    if (typeof matcher === 'string') {
      return text === matcher || aria === matcher;
    }
    return matcher.test(text) || matcher.test(aria);
  };

  const isTestIdVisible = async (testId: string): Promise<boolean> => {
    const node = await findTestIdNode(testId);
    if (!node) return false;
    const box = await getBoxCenter(cdp, node.backendNodeId);
    return Boolean(box && box.width > 0 && box.height > 0);
  };

  const waitForTestId = async (testId: string, timeoutMs = 5000): Promise<void> => {
    await expect
      .poll(async () => isTestIdVisible(testId), {
        timeout: timeoutMs,
        message: `Expected closed shadow overlay [data-testid="${testId}"] to be visible`,
      })
      .toBe(true);
  };

  const waitForTestIdHidden = async (testId: string, timeoutMs = 5000): Promise<void> => {
    await expect
      .poll(async () => isTestIdVisible(testId), {
        timeout: timeoutMs,
        message: `Expected closed shadow overlay [data-testid="${testId}"] to be hidden`,
      })
      .toBe(false);
  };

  const getTextByTestId = async (testId: string): Promise<string> => {
    const node = await findTestIdNode(testId);
    return node ? getNodeText(node).replace(/\s+/g, ' ').trim() : '';
  };

  const getAllText = async (): Promise<string> => {
    const res = await getClosedOverlayRoot(cdp);
    return res ? getNodeText(res.shadowRoot).replace(/\s+/g, ' ').trim() : '';
  };

  const clickNode = async (node: CdpDomNode): Promise<void> => {
    const box = await getBoxCenter(cdp, node.backendNodeId);
    if (!box) {
      throw new Error(`Closed shadow overlay node ${node.nodeName} has no visible box to click`);
    }
    // Real Chromium input event -> isTrusted === true!
    await page.mouse.click(box.x, box.y);
  };

  const clickByTestId = async (testId: string, timeoutMs = 5000): Promise<void> => {
    await waitForTestId(testId, timeoutMs);
    const node = await findTestIdNode(testId);
    if (!node) throw new Error(`Closed shadow overlay [data-testid="${testId}"] not found`);
    await clickNode(node);
  };

  const clickButton = async (
    matcher: string | RegExp,
    withinTestId?: string,
    timeoutMs = 5000
  ): Promise<void> => {
    let targetNode: CdpDomNode | null = null;
    await expect
      .poll(
        async () => {
          const res = await getClosedOverlayRoot(cdp);
          if (!res) return false;
          const scope = withinTestId
            ? findInSubtree(res.shadowRoot, (n) => getAttr(n, 'data-testid') === withinTestId)
            : res.shadowRoot;
          if (!scope) return false;
          const btn = findInSubtree(scope, (n) => matchButton(n, matcher));
          if (!btn) return false;
          const box = await getBoxCenter(cdp, btn.backendNodeId);
          if (!box) return false;
          targetNode = btn;
          return true;
        },
        {
          timeout: timeoutMs,
          message: `Expected closed shadow button ${String(matcher)}${withinTestId ? ` inside ${withinTestId}` : ''} to be clickable`,
        }
      )
      .toBe(true);
    if (!targetNode) throw new Error(`Button ${String(matcher)} not found`);
    await clickNode(targetNode);
  };

  const getComputedStyleByTestId = async (testId: string): Promise<Record<string, string>> => {
    await cdp.send('CSS.enable');
    const node = await findTestIdNode(testId);
    if (!node) throw new Error(`Closed shadow overlay [data-testid="${testId}"] not found`);
    const { computedStyle } = (await cdp.send('CSS.getComputedStyleForNode', {
      nodeId: node.nodeId,
    })) as { computedStyle: Array<{ name: string; value: string }> };
    const map: Record<string, string> = {};
    for (const entry of computedStyle) {
      map[entry.name] = entry.value;
    }
    return map;
  };

  const dispose = async (): Promise<void> => {
    await cdp.detach().catch(() => undefined);
  };

  return {
    isTestIdVisible,
    waitForTestId,
    waitForTestIdHidden,
    getTextByTestId,
    getAllText,
    clickByTestId,
    clickButton,
    getComputedStyleByTestId,
    dispose,
  };
}
