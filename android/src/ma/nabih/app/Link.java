package ma.nabih.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import org.json.JSONObject;

/**
 * The line to the computer. The phone knows it by the fingerprint of its certificate, read in the code on its screen:
 * any other machine, even with the same address, is refused before a word is said.
 */
final class Link {
  private static final String STORE = "AndroidKeyStore", ALIAS = "nabih";
  private static final int FIND_PORT = 37322;
  private static Link one;

  static synchronized Link of(Context c) {
    if (one == null) one = new Link(c.getApplicationContext());
    return one;
  }

  private final SharedPreferences kept;
  private final Object finding = new Object();
  private volatile String print, token;
  private volatile SSLSocketFactory sockets;

  private Link(Context c) {
    kept = c.getSharedPreferences("link", Context.MODE_PRIVATE);
    print = kept.getString("print", null);
    token = open(kept.getString("token", null));
  }

  boolean joined() { return print != null && token != null; }
  String pc() { return kept.getString("pc", ""); }
  long after() { return kept.getLong("after", 0); }
  void after(long n) { kept.edit().putLong("after", n).apply(); }
  boolean locked() { return kept.getBoolean("locked", false); }
  void locked(boolean on) { kept.edit().putBoolean("locked", on).apply(); }

  // ---------------------------------------------------------------- the secret, closed with a key of the phone's safe
  private static SecretKey key() throws Exception {
    KeyStore s = KeyStore.getInstance(STORE);
    s.load(null);
    if (s.getKey(ALIAS, null) instanceof SecretKey) return (SecretKey) s.getKey(ALIAS, null);
    KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
    g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
    return g.generateKey();
  }
  private static String close(String text) throws Exception {
    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
    c.init(Cipher.ENCRYPT_MODE, key());
    return Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(c.doFinal(text.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
  }
  private static String open(String closed) {
    if (closed == null) return null;
    try {
      String[] p = closed.split(":");
      Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
      return new String(c.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    } catch (Exception e) {
      return null; // the phone was reset: it joins again
    }
  }

  // ---------------------------------------------------------------- only this computer
  static String sha(byte[] b) {
    try {
      return Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(b), Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }
  private static String sha(String s) { return sha(s.getBytes(StandardCharsets.UTF_8)); }

  private static SSLSocketFactory only(final String print) throws IOException {
    try {
      SSLContext x = SSLContext.getInstance("TLSv1.3");
      x.init(null, new TrustManager[] {new X509TrustManager() {
        @Override public void checkClientTrusted(X509Certificate[] c, String a) throws CertificateException { throw new CertificateException("no"); }
        @Override public void checkServerTrusted(X509Certificate[] c, String a) throws CertificateException {
          if (c == null || c.length == 0 || !MessageDigest.isEqual(sha(c[0].getEncoded()).getBytes(StandardCharsets.UTF_8), print.getBytes(StandardCharsets.UTF_8))) throw new CertificateException("This is not your computer.");
        }
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
      }}, new SecureRandom());
      return x.getSocketFactory();
    } catch (Exception e) {
      throw new IOException(e);
    }
  }

  static final class Answer {
    final int status;
    final JSONObject body;
    Answer(int status, JSONObject body) { this.status = status; this.body = body; }
    String error() { return body.optString("error", "It did not work (" + status + ")."); }
  }

  private static HttpsURLConnection connect(String at, String path, String method, SSLSocketFactory f, final String print, String token, int read) throws IOException {
    HttpsURLConnection c = (HttpsURLConnection) new URL("https://" + at + path).openConnection(Proxy.NO_PROXY);
    c.setSSLSocketFactory(f);
    // The name is an address of the home: the fingerprint says who it is, a second time here.
    c.setHostnameVerifier((host, s) -> {
      try {
        return MessageDigest.isEqual(sha(s.getPeerCertificates()[0].getEncoded()).getBytes(StandardCharsets.UTF_8), print.getBytes(StandardCharsets.UTF_8));
      } catch (Exception e) {
        return false;
      }
    });
    c.setInstanceFollowRedirects(false);
    c.setUseCaches(false);
    c.setConnectTimeout(4000);
    c.setReadTimeout(read);
    c.setRequestMethod(method);
    c.setRequestProperty("x-nabih", "1");
    if (token != null) c.setRequestProperty("Authorization", "Bearer " + token);
    return c;
  }
  private static byte[] all(InputStream in, int most) throws IOException {
    ByteArrayOutputStream o = new ByteArrayOutputStream();
    if (in == null) return new byte[0];
    byte[] b = new byte[16384];
    for (int n; (n = in.read(b)) > 0; ) {
      o.write(b, 0, n);
      if (o.size() > most) throw new IOException("too long");
    }
    in.close();
    return o.toByteArray();
  }
  private static Answer read(HttpsURLConnection c) throws IOException {
    int status = c.getResponseCode();
    String text = new String(all(status < 400 ? c.getInputStream() : c.getErrorStream(), 40_000_000), StandardCharsets.UTF_8);
    try {
      return new Answer(status, new JSONObject(text));
    } catch (Exception e) {
      return new Answer(status, new JSONObject());
    }
  }
  private static Answer send(String at, String path, String method, String body, SSLSocketFactory f, String print, String token, int read) throws IOException {
    HttpsURLConnection c = connect(at, path, method, f, print, token, read);
    if (body != null) {
      byte[] b = body.getBytes(StandardCharsets.UTF_8);
      c.setDoOutput(true);
      c.setRequestProperty("Content-Type", "application/json");
      c.setFixedLengthStreamingMode(b.length);
      try (OutputStream o = c.getOutputStream()) { o.write(b); }
    }
    return read(c);
  }

  // ---------------------------------------------------------------- where the computer is now
  private SSLSocketFactory sockets() throws IOException {
    SSLSocketFactory f = sockets;
    return f != null ? f : (sockets = only(print));
  }
  private List<String> places() {
    Set<String> l = new LinkedHashSet<>();
    l.add(kept.getString("at", ""));
    l.addAll(Arrays.asList(kept.getString("all", "").split(",")));
    l.remove("");
    return new ArrayList<>(l);
  }
  /** Asks all the known addresses at once, then the whole Wi-Fi. */
  private String find() throws IOException {
    synchronized (finding) {
      String at = first(places());
      if (at == null) at = first(around());
      if (at == null) throw new IOException("Your computer does not answer. Is Nabih open on it, and are you on the same Wi-Fi?");
      Set<String> all = new LinkedHashSet<>(Collections.singletonList(at));
      all.addAll(places());
      kept.edit().putString("at", at).putString("all", String.join(",", new ArrayList<>(all).subList(0, Math.min(8, all.size())))).apply();
      return at;
    }
  }
  private String first(List<String> list) throws IOException {
    if (list.isEmpty()) return null;
    final SSLSocketFactory f = sockets();
    final String p = print, t = token;
    ExecutorService pool = Executors.newFixedThreadPool(list.size());
    try {
      ExecutorCompletionService<String> race = new ExecutorCompletionService<>(pool);
      for (final String at : list) race.submit(() -> send(at, "/hello", "GET", null, f, p, t, 5000).status > 0 ? at : null);
      long end = System.currentTimeMillis() + 7000;
      for (int i = 0; i < list.size(); i++) {
        Future<String> d = race.poll(Math.max(1, end - System.currentTimeMillis()), TimeUnit.MILLISECONDS);
        if (d == null) return null;
        try {
          if (d.get() != null) return d.get();
        } catch (Exception e) {
          /* not at this address */
        }
      }
      return null;
    } catch (InterruptedException e) {
      return null;
    } finally {
      pool.shutdownNow();
    }
  }
  /** The router gave the computer another address: only the right one can answer this question. */
  private List<String> around() {
    List<String> found = new ArrayList<>();
    try (DatagramSocket s = new DatagramSocket()) {
      s.setBroadcast(true);
      s.setSoTimeout(700);
      byte[] r = new byte[18];
      new SecureRandom().nextBytes(r);
      String nonce = Base64.encodeToString(r, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
      byte[] ask = ("Nabih? " + nonce + " " + sha(print + " " + nonce)).getBytes(StandardCharsets.US_ASCII);
      Set<InetAddress> to = new LinkedHashSet<>();
      to.add(InetAddress.getByName("255.255.255.255"));
      for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) if (n.isUp() && !n.isLoopback()) for (InterfaceAddress a : n.getInterfaceAddresses()) if (a.getBroadcast() != null) to.add(a.getBroadcast());
      for (int turn = 0; turn < 2 && found.isEmpty(); turn++) {
        for (InetAddress a : to) try { s.send(new DatagramPacket(ask, ask.length, a, FIND_PORT)); } catch (IOException e) { /* not on this network */ }
        try {
          for (;;) {
            DatagramPacket d = new DatagramPacket(new byte[200], 200);
            s.receive(d);
            String[] w = new String(d.getData(), 0, d.getLength(), StandardCharsets.US_ASCII).split(" ");
            if (w.length == 3 && w[0].equals("Nabih!") && w[1].equals(sha(nonce + " " + print)) && w[2].matches("\\d{2,5}")) found.add(d.getAddress().getHostAddress() + ":" + w[2]);
          }
        } catch (IOException e) {
          /* no more answers */
        }
      }
    } catch (Exception e) {
      /* no network */
    }
    return found;
  }

  // ---------------------------------------------------------------- what the app asks
  /** Joins with the code of the screen: gives the number to compare, then waits for the yes of the computer. */
  interface Number { void show(String number); }
  void join(String code, String name, Number number) throws Exception {
    Uri u = Uri.parse(code.trim());
    String hosts = u.isHierarchical() ? u.getQueryParameter("h") : null;
    if (!"nabih".equals(u.getScheme()) || !"join".equals(u.getHost()) || hosts == null) throw new IOException("This is not the code of Nabih. On the computer: Settings, Phone, Connect a phone.");
    String port = u.getQueryParameter("p"), p = u.getQueryParameter("f"), secret = u.getQueryParameter("c"), pc = u.getQueryParameter("n");
    if (port == null || !port.matches("\\d{2,5}") || p == null || !p.matches("[\\w-]{43}") || secret == null) throw new IOException("This code is not complete.");
    List<String> all = new ArrayList<>();
    for (String h : hosts.split(",")) if (h.matches("\\d{1,3}(\\.\\d{1,3}){3}")) all.add(h + ":" + port);
    SSLSocketFactory f = only(p);
    JSONObject ask = new JSONObject().put("code", secret).put("name", name);
    String at = null;
    IOException last = null;
    // /hello says no without a key, but it says that the computer is there: the code itself is given once.
    for (String a : all) {
      try {
        send(a, "/hello", "GET", null, f, p, null, 5000);
        at = a;
        break;
      } catch (IOException e) {
        last = e;
      }
    }
    if (at == null) throw new IOException("The computer does not answer. Use the same Wi-Fi on both. If Windows asked whether Nabih may use the network, say yes." + (last == null || last.getMessage() == null ? "" : " (" + last.getMessage() + ")"));
    Answer a = send(at, "/join", "POST", ask.toString(), f, p, null, 15000);
    if (a.status != 200) throw new IOException(a.error());
    number.show(a.body.getString("number"));
    Answer in = send(at, "/joined?id=" + Uri.encode(a.body.getString("wait")), "GET", null, f, p, null, 100_000);
    if (in.status != 200) throw new IOException(in.error());
    String t = in.body.getString("token");
    kept.edit().putString("print", p).putString("token", close(t)).putString("at", at).putString("all", String.join(",", all)).putString("pc", in.body.optString("pc", pc == null ? "" : pc)).putLong("after", in.body.optLong("now")).commit();
    print = p;
    token = t;
    sockets = f;
  }
  void leave() {
    print = null;
    token = null;
    sockets = null;
    kept.edit().clear().commit();
  }

  Answer ask(String method, String path, String body, int read) throws IOException {
    if (!joined()) throw new IOException("Connect to your computer first.");
    String at = kept.getString("at", "");
    Answer a;
    try {
      a = send(at, path, method, body, sockets(), print, token, read);
    } catch (java.net.SocketTimeoutException e) {
      // The question arrived, the answer is late: it is not asked twice.
      if (body != null && e.getMessage() != null && !e.getMessage().contains("connect")) throw e;
      a = send(find(), path, method, body, sockets(), print, token, read);
    } catch (java.net.SocketException | javax.net.ssl.SSLException e) {
      // Asked again only when it surely did not arrive.
      if (body != null && !(e instanceof java.net.ConnectException || e instanceof java.net.NoRouteToHostException || e instanceof javax.net.ssl.SSLHandshakeException)) throw e;
      a = send(find(), path, method, body, sockets(), print, token, read);
    }
    // Taken away on the computer: this phone forgets it too.
    if (a.status == 401) leave();
    return a;
  }

  interface Progress { void at(long done, long of); }
  /** A file of the computer, given to `out`. */
  void get(String path, OutputStream out, Progress p) throws IOException {
    HttpsURLConnection c = connect(find(), "/file?path=" + Uri.encode(path), "GET", sockets(), print, token, 60_000);
    if (c.getResponseCode() != 200) throw new IOException(read(c).error());
    long of = c.getContentLengthLong(), done = 0;
    try (InputStream in = c.getInputStream()) {
      byte[] b = new byte[65536];
      for (int n; (n = in.read(b)) > 0; ) {
        out.write(b, 0, n);
        p.at(done += n, of);
      }
    }
    if (of >= 0 && done != of) throw new IOException("The file did not arrive whole. Try again.");
  }
}
