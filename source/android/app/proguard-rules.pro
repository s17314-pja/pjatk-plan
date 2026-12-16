# Android X509TrustManagerExtensions finds this public overload by its exact name
# and signature. R8 cannot see that platform reflection; retain the concrete class
# and this entry point, while allowing all unrelated application/library code to shrink.
-keep class pl.pjatk.plan.demo.SupplementalChainTrustManager {
    public java.util.List checkServerTrusted(java.security.cert.X509Certificate[], java.lang.String, java.lang.String);
}
