package org.saeedos.host;
import java.io.IOException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Examine only canonical SAEED metadata. Never send lesson body to the trusted shell. */
final class LessonDescriptor {
    static final int MAX_METADATA=512*1024;
    private static final Pattern SCRIPT=Pattern.compile("<script\\b",Pattern.CASE_INSENSITIVE);
    private static final Pattern ID=Pattern.compile("\\bid\\s*=\\s*['\"]saeed-metadata['\"]",Pattern.CASE_INSENSITIVE);
    private static final Pattern CANONICAL=Pattern.compile("<script\\s+type=\"application/json\"\\s+id=\"saeed-metadata\"\\s*>",Pattern.CASE_INSENSITIVE);
    private static final Pattern END=Pattern.compile("</script\\s*>",Pattern.CASE_INSENSITIVE);
    static String extract(String html)throws IOException {
        if(html.indexOf('\0')>=0)throw new IOException("invalid HTML");
        Matcher start=SCRIPT.matcher(html);String metadata=null;int cursor=0;
        while(start.find(cursor)){
            int end=html.indexOf('>',start.end());if(end<0)break;
            int begin=start.start();cursor=end+1;
            if(!ID.matcher(html).region(begin,cursor).find())continue;
            if(metadata!=null||!CANONICAL.matcher(html).region(begin,cursor).matches())throw new IOException("ambiguous or unsupported metadata");
            Matcher close=END.matcher(html);if(!close.find(cursor)||close.start()-cursor>MAX_METADATA)throw new IOException("metadata size or closing tag");
            metadata=html.substring(cursor,close.start());
        }
        return metadata;
    }
}
