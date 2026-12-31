package ma.nabih.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Matrix;
import android.graphics.SurfaceTexture;
import android.hardware.Camera;
import android.os.Bundle;
import android.view.Gravity;
import android.view.TextureView;
import android.widget.FrameLayout;
import android.widget.TextView;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.Collections;
import java.util.List;

/** Reads the code on the screen of the computer. The pictures stay in memory and are thrown away. */
@SuppressWarnings("deprecation")
public final class Scan extends Activity implements TextureView.SurfaceTextureListener {
  private Camera camera;
  private TextureView view;
  private volatile boolean busy, done;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    FrameLayout f = new FrameLayout(this);
    f.setBackgroundColor(0xff000000);
    view = new TextureView(this);
    view.setSurfaceTextureListener(this);
    f.addView(view, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
    TextView t = new TextView(this);
    t.setText("On the computer: Nabih, Settings, Phone, “Connect a phone”.\nPoint the camera at the code.");
    t.setTextColor(0xffffffff);
    t.setTextSize(16);
    t.setGravity(Gravity.CENTER);
    t.setBackgroundColor(0x99000000);
    int p = (int) (20 * getResources().getDisplayMetrics().density);
    t.setPadding(p, p, p, p * 3);
    f.addView(t, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
    setContentView(f);
  }

  @Override public void onSurfaceTextureAvailable(SurfaceTexture s, int w, int h) { begin(s, w, h); }
  @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s, int w, int h) {}
  @Override public void onSurfaceTextureUpdated(SurfaceTexture s) {}
  @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s) { end(); return true; }
  @Override protected void onResume() { super.onResume(); if (view.isAvailable()) begin(view.getSurfaceTexture(), view.getWidth(), view.getHeight()); }
  @Override protected void onPause() { end(); super.onPause(); }

  private void begin(SurfaceTexture s, int w, int h) {
    if (camera != null) return;
    try {
      int id = 0, turn = 90;
      Camera.CameraInfo in = new Camera.CameraInfo();
      for (int i = 0; i < Camera.getNumberOfCameras(); i++) {
        Camera.getCameraInfo(i, in);
        id = i;
        turn = in.facing == Camera.CameraInfo.CAMERA_FACING_FRONT ? (360 - in.orientation) % 360 : in.orientation;
        if (in.facing == Camera.CameraInfo.CAMERA_FACING_BACK) break;
      }
      camera = Camera.open(id);
      Camera.Parameters p = camera.getParameters();
      Camera.Size best = null;
      for (Camera.Size z : p.getSupportedPreviewSizes()) if (best == null || Math.abs(z.width * z.height - 1280 * 720) < Math.abs(best.width * best.height - 1280 * 720)) best = z;
      p.setPreviewSize(best.width, best.height);
      List<String> focus = p.getSupportedFocusModes();
      if (focus.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)) p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
      camera.setParameters(p);
      camera.setDisplayOrientation(turn);
      // The picture keeps its shape: it fills the screen and goes over its edges.
      float pw = turn % 180 == 0 ? best.width : best.height, ph = turn % 180 == 0 ? best.height : best.width, k = Math.max(w / pw, h / ph);
      Matrix m = new Matrix();
      m.setScale(pw * k / w, ph * k / h, w / 2f, h / 2f);
      view.setTransform(m);
      final int cw = best.width, ch = best.height;
      camera.setPreviewTexture(s);
      camera.setPreviewCallback((data, c) -> look(data, cw, ch));
      camera.startPreview();
    } catch (Exception e) {
      end();
      setResult(RESULT_CANCELED, new Intent().putExtra("error", "The camera does not open. Use “Paste the code” instead."));
      finish();
    }
  }
  private void end() {
    if (camera == null) return;
    camera.setPreviewCallback(null);
    camera.stopPreview();
    camera.release();
    camera = null;
  }
  private void look(byte[] data, int w, int h) {
    if (busy || done || data == null) return;
    busy = true;
    new Thread(() -> {
      try {
        String text = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new PlanarYUVLuminanceSource(data, w, h, 0, 0, w, h, false))), Collections.singletonMap(DecodeHintType.TRY_HARDER, true)).getText();
        if (text.startsWith("nabih://join?") && !done) {
          done = true;
          runOnUiThread(() -> { setResult(RESULT_OK, new Intent().putExtra("code", text)); finish(); });
        }
      } catch (Exception e) {
        /* no code in this picture */
      }
      busy = false;
    }).start();
  }
}
