import sys, cv2, numpy as np
D, name, x0, y0, x1, y1, s = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:7]), float(sys.argv[7])
im = cv2.imread(f'{D}/{name}.png')[y0:y1, x0:x1]
im = cv2.resize(im, None, fx=s, fy=s)
for gx in range((x0 // 50 + 1) * 50, x1, 50):
    X = int((gx - x0) * s); cv2.line(im, (X, 0), (X, im.shape[0]), (0, 255, 255) if gx % 100 == 0 else (0, 120, 120), 1)
    if gx % 100 == 0: cv2.putText(im, str(gx), (X + 2, 12), 0, 0.4, (0, 255, 255), 1)
for gy in range((y0 // 50 + 1) * 50, y1, 50):
    Y = int((gy - y0) * s); cv2.line(im, (0, Y), (im.shape[1], Y), (0, 255, 255) if gy % 100 == 0 else (0, 120, 120), 1)
    if gy % 100 == 0: cv2.putText(im, str(gy), (2, Y - 2), 0, 0.4, (0, 255, 255), 1)
cv2.imwrite(f'{D}/{name}_grid.png', im)
